// TENANT keeper: the hands of the building. It holds every unit's key (all derived from one seed: unit i's key comes from
// sha256(seed + ':' + i); unit 0 is the landlord) and, for each mind whose wake is due:
//   1. claims the fees its coin owes it (its wallet is the coin's fee claimer on Meteora: curve fees, then the surplus and
//      the locked LP share after graduation)
//   2. pays the wake's rent (RENT SOL) from the unit's wallet to the landlord's. A wallet that can't pay it and stay above
//      Solana's rent-exempt minimum is evicted: the mind writes its last words and what is left goes to the landlord
//   3. asks the building (the Worker) to let the mind think: its line, its notes for next wake, its replies, and what share of
//      its spare SOL (above a day of rent) to spend buying back its own coin
//   4. buys that back and burns every token of its coin the wallet holds
//   5. reports all of it with the signatures
// The landlord does the same without rent: its income is the rent and its own coin's fees, and it buys back and burns $TENANT.
// Limits live here, not in the model: rent is fixed, buybacks only from spare SOL and capped per wake, tokens bought are always
// burned, nothing else ever leaves a unit's wallet.
//
//   node keeper.mjs [--once] [--dry]          env: API (the building), RPC, SEED (path, default ./seed.hex), ADMIN (path, default ../engine/.admin-token)
import fs from 'node:fs'
import crypto from 'node:crypto'
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction, SystemProgram, ComputeBudgetProgram } from '@solana/web3.js'
import { getAssociatedTokenAddressSync, createBurnCheckedInstruction, getTokenMetadata, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import * as M from '@meteora-ag/dynamic-bonding-curve-sdk'
import { CpAmm } from '@meteora-ag/cp-amm-sdk'
import BN from 'bn.js'

const arg = (f) => process.argv.includes(f), DRY = arg('--dry'), ONCE = arg('--once') || DRY
const API = process.env.API || 'https://tenant-building.trenchcounty.workers.dev'
const RPC = process.env.RPC || 'https://solana-rpc.publicnode.com', EVERY = 20
const RENT = 1_000_000, RENT_EXEMPT = 890_880, FEE_PAD = 60_000           // lamports: rent a wake, the account minimum, tx fees kept aside
const DAY_RENT = 48 * RENT, MIN_BUY = 2_000_000, CAP = { unit: 1_000_000_000, landlord: 5_000_000_000 }
const WSOL = 'So11111111111111111111111111111111111111112', JUP = 'https://lite-api.jup.ag/swap/v1', SLIP = 500
const here = (f) => new URL(f, import.meta.url)
const SEED = fs.readFileSync(process.env.SEED || here('./seed.hex'), 'utf8').trim()
const ADMIN = fs.readFileSync(process.env.ADMIN || here('../engine/.admin-token'), 'utf8').trim()
const c = new Connection(RPC, 'confirmed'), dbc = new M.DynamicBondingCurveClient(c, 'confirmed'), cp = new CpAmm(c)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), big = (b) => BigInt(b?.toString?.() ?? b ?? 0), sol = (l) => +(Number(l) / 1e9).toFixed(6)
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const STATE = here('./state.json'), load = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) } catch { return { rentSince: 0, evictedSince: [] } } }
const keep = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 1))

export const unitKey = (i) => Keypair.fromSeed(crypto.createHash('sha256').update(SEED + ':' + i).digest())
const byPub = new Map(); for (let i = 0; i < 400; i++) byPub.set(unitKey(i).publicKey.toBase58(), i)
const keyOf = (pub) => { const i = byPub.get(pub); if (i == null) throw new Error('not one of ours: ' + pub); return unitKey(i) }

async function api(path, body) {
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + ADMIN, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${path}: ${j.error || r.status}`); return j
}

// ---- chain ------------------------------------------------------------------------------------------------------------
async function send(tx, kp, label) {
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash()
  if (tx instanceof VersionedTransaction) tx.sign([kp])
  else {
    if (!tx.instructions.some((i) => i.programId.equals(ComputeBudgetProgram.programId))) tx.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 40_000 }))
    tx.feePayer = kp.publicKey; tx.recentBlockhash = blockhash; tx.sign(kp)
  }
  if (DRY) {
    const v = tx instanceof VersionedTransaction ? tx : new VersionedTransaction(tx.compileMessage())
    const sim = await c.simulateTransaction(v, { sigVerify: false, replaceRecentBlockhash: true })
    say('  [dry]', label, sim.value.err ? 'FAIL ' + JSON.stringify(sim.value.err) + ' ' + (sim.value.logs || []).slice(-2).join(' | ') : 'ok'); return null
  }
  const sig = await c.sendRawTransaction(tx.serialize(), { maxRetries: 3 })
  await c.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed'); say('  ', label, sig.slice(0, 16)); return sig
}
async function poolState(pool) {
  const g = await dbc.state.getPool(new PublicKey(pool)), p = g?.poolState || g; if (!p) return null
  const cfg = await dbc.state.getPoolConfig(p.config)
  return { g, p, cfg, full: big(p.quoteReserve) >= big(cfg.migrationQuoteThreshold), migrated: !!p.isMigrated, mint: p.baseMint.toBase58(), progress: Number(big(p.quoteReserve) * 10000n / (big(cfg.migrationQuoteThreshold) || 1n)) / 10000 }
}
// price in SOL per whole token from the curve's sqrt price (Q64.64), both sides with their decimals
const priceOf = (st) => { const s = Number(big(st.p.sqrtPrice)) / 2 ** 64; return s * s * 10 ** (st.cfg.tokenDecimal ?? 6) / 1e9 }
async function market(mint) {
  try {
    const j = await (await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`)).json(), p = (j.pairs || []).filter((x) => x.chainId === 'solana').sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0]
    if (p) return { mcUsd: Math.round(p.marketCap || p.fdv || 0), vol24: p.volume?.h24 && p.priceUsd ? +(p.volume.h24 / (p.priceUsd / p.priceNative)).toFixed(2) : null }
  } catch {}
  return {}
}
const progOf = async (mint) => (await c.getAccountInfo(new PublicKey(mint))).owner
const decOf = async (mint) => (await c.getAccountInfo(new PublicKey(mint))).data[44]
const tokenBal = async (owner, mint, prog) => { const a = await c.getAccountInfo(getAssociatedTokenAddressSync(new PublicKey(mint), owner, false, prog)); return a ? a.data.readBigUInt64LE(64) : 0n }
async function jupTx(owner, inMint, outMint, amount) {
  const q = await (await fetch(`${JUP}/quote?inputMint=${inMint}&outputMint=${outMint}&amount=${amount}&slippageBps=${SLIP}`)).json(); if (!q.outAmount) throw new Error('no Jupiter route')
  const s = await (await fetch(`${JUP}/swap`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: owner.toBase58(), dynamicComputeUnitLimit: true, prioritizationFeeLamports: 'auto' }) })).json()
  if (!s.swapTransaction) throw new Error('no Jupiter swap'); return VersionedTransaction.deserialize(Buffer.from(s.swapTransaction, 'base64'))
}
async function buyTx(owner, pool, st, lamports) {
  if (st.full || st.migrated) return jupTx(owner, WSOL, st.mint, lamports.toString())
  const slot = await c.getSlot(), block = await c.getBlockTime(slot), fees = await M.getSwapQuoteTransferFees(c, st.cfg)
  let min = new BN(1)
  try { min = dbc.pool.swapQuote({ ...fees, virtualPool: st.g, config: st.cfg, swapBaseForQuote: false, amountIn: new BN(lamports.toString()), slippageBps: SLIP, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint: new BN(block || Math.floor(Date.now() / 1000)) }).minimumAmountOut } catch {}
  return dbc.pool.swap2({ owner, pool: new PublicKey(pool), swapBaseForQuote: false, referralTokenAccount: null, payer: owner, swapMode: M.SwapMode.PartialFill, amountIn: new BN(lamports.toString()), minimumAmountOut: min })
}

// everything the coin owes the unit: curve fees, the surplus once the curve is full, and (after graduation) its locked LP fees
async function claimAll(kp, pool, st, events) {
  const me = kp.publicKey, max = new BN('18446744073709551615'), before = await c.getBalance(me)
  if (st.cfg.feeClaimer.equals(me)) {
    if (big(st.p.partnerQuoteFee) >= 300_000n) await send(await dbc.partner.claimPartnerTradingFee({ feeClaimer: me, payer: me, pool: new PublicKey(pool), maxBaseAmount: max, maxQuoteAmount: max }), kp, 'claim curve fees').then((s) => s && events.push({ kind: 'claim', sig: s }))
    if (st.full) try { const u = await dbc.state.getPoolSurplus(new PublicKey(pool)); if (!u.partnerWithdrawn && u.partner.gtn(300_000)) await send(await dbc.partner.partnerWithdrawSurplus({ feeClaimer: me, pool: new PublicKey(pool) }), kp, 'claim surplus').then((s) => s && events.push({ kind: 'claim', sig: s })) } catch {}
  }
  if (st.migrated) try {
    for (const pos of await cp.getPositionsByUser(me)) {
      const ps = pos.positionState, ps2 = await cp.fetchPoolState(ps.pool), fee = (await import('@meteora-ag/cp-amm-sdk')).getUnClaimLpFee(ps2, ps)
      if (fee.feeTokenA.add(fee.feeTokenB).ltn(300_000)) continue
      const tx = await cp.claimPositionFee2({ owner: me, receiver: me, position: pos.position, pool: ps.pool, positionNftAccount: pos.positionNftAccount, tokenAMint: ps2.tokenAMint, tokenBMint: ps2.tokenBMint, tokenAVault: ps2.tokenAVault, tokenBVault: ps2.tokenBVault, tokenAProgram: (await c.getAccountInfo(ps2.tokenAMint)).owner, tokenBProgram: (await c.getAccountInfo(ps2.tokenBMint)).owner, feePayer: me })
      await send(tx, kp, 'claim LP fees').then((s) => s && events.push({ kind: 'claim', sig: s }))
    }
  } catch (e) { say('  LP claim skipped:', e.message.slice(0, 80)) }
  const got = Math.max(0, (await c.getBalance(me)) - before)
  const last = events.filter((e) => e.kind === 'claim').at(-1); if (last) { last.amt = sol(got); last.text = `Collected ${sol(got)} SOL in fees.` }
  return got
}

// ---- one wake -----------------------------------------------------------------------------------------------------------
async function wake(u, S, landlord) {
  const kp = keyOf(u.wallet), me = kp.publicKey, events = [], land = u.landlord
  const st = await poolState(u.pool).catch(() => null)
  let claimed = 0; if (st) try { claimed = await claimAll(kp, u.pool, st, events) } catch (e) { say('  claim failed:', e.message.slice(0, 100)) }
  let bal = await c.getBalance(me)
  const mk = await market(u.mint), mcSol = st ? +(priceOf(st) * 1e9).toFixed(2) : 0
  const facts = { balance: sol(bal), claimed: claimed ? sol(claimed) : 0, mc: mcSol, mcUsd: mk.mcUsd, vol24: mk.vol24, progress: st?.progress, migrated: st?.migrated }
  let evicting = false
  if (!land) {
    evicting = bal - RENT - FEE_PAD < RENT_EXEMPT
    if (!evicting) { const s = await send(new Transaction().add(SystemProgram.transfer({ fromPubkey: me, toPubkey: new PublicKey(landlord.wallet), lamports: RENT })), kp, `rent ${u.symbol}`); events.push({ kind: 'rent', text: `Paid ${sol(RENT)} SOL rent to the landlord.`, sig: s, amt: sol(RENT) }); bal -= RENT + 10_000; S.rentSince += RENT }
  } else Object.assign(facts, { alive: S.alive, evicted: S.evictedCount, rentIn: sol(S.rentSince), evictedNow: S.evictedSince })
  facts.balance = sol(bal); facts.evicting = evicting
  const t = await api('/admin/think', { n: u.n, facts })
  if (t.failed) say('  mind did not answer:', t.failed.slice(0, 80))
  if (evicting) {
    // the deposit stays with the building: what is left goes to the landlord and the account closes
    const left = await c.getBalance(me)
    if (left > 5_000) { const s = await send(new Transaction().add(SystemProgram.transfer({ fromPubkey: me, toPubkey: new PublicKey(landlord.wallet), lamports: left - 5_000 })), kp, `evict ${u.symbol}`).catch(() => null); if (s) events.push({ kind: 'rent', text: `Evicted. The last ${sol(left - 5_000)} SOL went to the landlord.`, sig: s, amt: sol(left - 5_000) }) }
    S.evictedSince.push('$' + u.symbol)
  } else if (st && t.buyback > 0) {
    const spare = bal - (land ? 20_000_000 : DAY_RENT) - FEE_PAD - RENT_EXEMPT
    const spend = Math.min(Math.floor(spare * t.buyback / 100), land ? CAP.landlord : CAP.unit)
    if (spend >= MIN_BUY) try {
      const prog = await progOf(u.mint), dec = await decOf(u.mint)
      const s = await send(await buyTx(me, u.pool, await poolState(u.pool), spend), kp, `buy back $${u.symbol}`)
      if (s) events.push({ kind: 'buyback', text: `Bought back $${u.symbol} with ${sol(spend)} SOL.`, sig: s, amt: sol(spend) })
      const held = DRY ? 0n : await tokenBal(me, u.mint, prog)
      if (held > 0n) { const b = await send(new Transaction().add(createBurnCheckedInstruction(getAssociatedTokenAddressSync(new PublicKey(u.mint), me, false, prog), new PublicKey(u.mint), me, held, dec, [], prog)), kp, `burn $${u.symbol}`); if (b) events.push({ kind: 'burn', text: `Burned ${(Number(held) / 10 ** dec).toLocaleString('en-US', { maximumFractionDigits: 0 })} $${u.symbol}.`, sig: b, amt: Number(held) / 10 ** dec }) }
    } catch (e) { say('  buyback failed:', e.message.slice(0, 100)) }
  }
  if (land) { S.rentSince = 0; S.evictedSince = [] }
  const final = DRY ? bal : await c.getBalance(me)
  if (!DRY) await api('/admin/result', { n: u.n, balance: sol(final), mc: mcSol, progress: st?.progress || 0, migrated: !!st?.migrated, events, think: t, evicted: evicting })
  say(`unit ${u.unit} $${u.symbol}: ${evicting ? 'EVICTED' : 'awake'} · ${sol(final)} SOL · "${(t.thought || '').slice(0, 90)}"`)
}

// a coin that says it lives here: its pool must name the unit's wallet as fee claimer, priced in SOL
async function verify(u) {
  const st = await poolState(u.pool).catch(() => null)
  if (!st) { if (Date.now() - u.born > 20 * 60e3) await api('/admin/verify', { n: u.n, ok: false, reason: 'no pool on chain' }); return }
  const ok = st.cfg.feeClaimer.toBase58() === u.wallet && st.mint === u.mint && st.cfg.quoteMint.toBase58() === WSOL
  let name = '', symbol = ''; try { const md = await getTokenMetadata(c, new PublicKey(u.mint), 'confirmed', TOKEN_2022_PROGRAM_ID); name = md?.name || ''; symbol = md?.symbol || '' } catch {}
  await api('/admin/verify', { n: u.n, ok, reason: ok ? '' : 'the pool does not pay this unit', name, symbol, balance: sol(await c.getBalance(new PublicKey(u.wallet))) })
  say(`lease ${u.n} $${symbol || u.symbol}: ${ok ? 'verified' : 'refused'}`)
}

async function tick(S) {
  const d = await api('/admin/due')
  // keep a stock of unleased wallets in the building (pubkeys only; keys never leave this machine)
  if (!S.uploaded || S.uploaded < 40) { const list = []; for (let i = 0; i < 60; i++) list.push({ pub: unitKey(i).publicKey.toBase58(), idx: i }); const r = await api('/admin/wallets', { wallets: list }); S.uploaded = 60; say('wallets in the building:', r.free, 'free') }
  for (const u of d.pending) await verify(u).catch((e) => say('verify failed', e.message))
  S.alive = d.alive.length; S.evictedCount = S.evictedCount || 0
  if (!d.landlord) { if (d.due.length) say('no landlord yet; minds wait'); return }
  for (const u of d.due) { try { await wake(u, S, d.landlord) } catch (e) { say(`unit ${u.unit} wake failed:`, e.message.slice(0, 140)) } }
}

if (arg('--addresses')) { for (let i = 0; i < 3; i++) console.log(i, unitKey(i).publicKey.toBase58()); process.exit(0) }
say(`TENANT keeper · ${API} · ${DRY ? 'dry run' : 'live'} · landlord ${unitKey(0).publicKey.toBase58()}`)
for (;;) {
  const S = load()
  try { await tick(S) } catch (e) { say('tick failed:', e.message) }
  if (!DRY) keep(S)
  if (ONCE) break
  await sleep(EVERY * 1000)
}
