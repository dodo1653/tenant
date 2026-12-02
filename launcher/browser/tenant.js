// TENANT launcher: a coin on Meteora's Dynamic Bonding Curve whose config names its unit's wallet as fee claimer. The launching
// wallet keeps 50 % of the trading fees and half of the locked LP after graduation; the unit (the coin's mind) gets the other
// half, which is its only income. The unit's first rent (the deposit) is paid in the same approval. Bundled into
// dist/tenant.js (window.TenantLaunch). Settings: globalThis.TENANT_LAUNCH = { api, rpc }.
import { Buffer } from 'buffer'
globalThis.Buffer = globalThis.Buffer || Buffer
import { Connection, PublicKey, Keypair, SystemProgram, ComputeBudgetProgram, Transaction, VersionedTransaction } from '@solana/web3.js'
import * as M from '@meteora-ag/dynamic-bonding-curve-sdk'
import BN from 'bn.js'

const CFG = Object.assign({ api: '/api/r', rpc: 'https://solana-rpc.publicnode.com', priorityMicroLamports: 250_000 }, globalThis.TENANT_LAUNCH || {})
const WSOL = new PublicKey('So11111111111111111111111111111111111111112')
const conn = () => new Connection(CFG.rpc, 'confirmed')
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))
export const wallet = () => globalThis.phantom?.solana || globalThis.solflare || globalThis.backpack || (globalThis.solana?.signTransaction ? globalThis.solana : null)
export async function connect() { const w = wallet(); if (!w) throw new Error('no Solana wallet found (Phantom, Solflare or Backpack)'); const r = await w.connect(); return (r?.publicKey || w.publicKey).toString() }

// startAt / graduateAt: market caps in SOL. 50 % anti-snipe fee falling to 1 % over two minutes
export function rules({ startAt = 30, graduateAt = 400, feeBps = 100 } = {}) {
  return M.buildCurveWithMarketCap({
    token: { tokenType: M.TokenType.Token2022, tokenBaseDecimal: M.TokenDecimal.SIX, tokenQuoteDecimal: 9, tokenAuthorityOption: M.TokenAuthorityOption.Immutable, totalTokenSupply: 1_000_000_000, leftover: 0 },
    fee: { baseFeeParams: { baseFeeMode: M.BaseFeeMode.FeeSchedulerExponential, feeSchedulerParam: { startingFeeBps: 5000, endingFeeBps: feeBps, numberOfPeriod: 60, totalDuration: 120 } },
      dynamicFeeEnabled: false, collectFeeMode: M.CollectFeeMode.QuoteToken, creatorTradingFeePercentage: 50, poolCreationFee: 0, enableFirstSwapWithMinFee: true },
    migration: { migrationOption: M.MigrationOption.MET_DAMM_V2, migrationFeeOption: M.MigrationFeeOption.FixedBps100, migrationFee: { feePercentage: 0, creatorFeePercentage: 0 } },
    liquidityDistribution: { partnerPermanentLockedLiquidityPercentage: 50, partnerLiquidityPercentage: 0, creatorPermanentLockedLiquidityPercentage: 50, creatorLiquidityPercentage: 0 },
    lockedVesting: { totalLockedVestingAmount: 0, numberOfVestingPeriod: 0, cliffUnlockAmount: 0, totalVestingDuration: 0, cliffDurationFromMigrationTime: 0 },
    activationType: M.ActivationType.Timestamp, initialMarketCap: startAt, migrationMarketCap: graduateAt,
  })
}
// how much SOL fills the curve
export const raises = (o) => Number(rules(o).migrationQuoteThreshold) / 1e9

export async function prepareImage(file) {
  const img = await createImageBitmap(file), s = Math.min(img.width, img.height), cv = document.createElement('canvas'); cv.width = cv.height = 512
  cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 512, 512); return cv.toDataURL('image/png')
}
async function upload(o) {
  const r = await fetch(`${CFG.api}?path=upload`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: o.name, symbol: o.symbol, description: o.description, image: o.image, website: o.website || '', twitter: o.twitter || '' }) })
  const j = await r.json().catch(() => ({})); if (j.error || !j.uri) throw new Error(j.error || 'the picture could not be saved'); return j
}
async function confirmed(c, sig) {
  for (let i = 0; i < 90; i++) {
    let s = null; try { s = (await c.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0] } catch { await sleep(1500); continue }
    if (s?.err) throw new Error('the transaction failed on chain: ' + JSON.stringify(s.err).slice(0, 120))
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) return
    await sleep(1000)
  }
  throw new Error('the transaction has not confirmed yet (' + sig + '); check it on solscan')
}

// o: owner, unit (the unit's wallet), deposit (SOL), name, symbol, description, image (data URL), startAt, graduateAt, buySol
export async function launch(o, note = () => {}) {
  const c = conn(), w = wallet(); if (!w) throw new Error('no Solana wallet found (Phantom, Solflare or Backpack)')
  const user = new PublicKey(o.owner), unit = new PublicKey(o.unit), key = Keypair.generate(), config = Keypair.generate(), cl = new M.DynamicBondingCurveClient(c, 'confirmed')
  note('saving the picture and details…'); const up = await upload(o)
  for (let i = 0; i < 3; i++) { const ok = await Promise.all([fetch(up.uri, { cache: 'reload' }), fetch(up.image, { cache: 'reload' })].map((p) => p.then((r) => r.ok).catch(() => false))); if (ok.every(Boolean)) break; await sleep(1500) }
  note('building the lease…')
  const params = { ...rules(o), config: config.publicKey, feeClaimer: unit, leftoverReceiver: user, quoteMint: WSOL, payer: user, preCreatePoolParam: { name: o.name, symbol: o.symbol, uri: up.uri, poolCreator: user, baseMint: key.publicKey } }
  const amount = new BN(Math.floor(+(o.buySol || 0) * 1e9)); let txs
  if (amount.gtn(0)) { const r = await cl.partner.createConfigAndPoolWithFirstBuy({ ...params, firstBuyParam: { buyer: user, buyAmount: amount, minimumAmountOut: new BN(1), referralTokenAccount: null } }); txs = [r.createConfigTx, r.createPoolWithFirstBuyTx] }
  else txs = [await cl.partner.createConfigAndPool(params)]
  // the deposit: the unit's first rent, from the launcher, in the first transaction
  txs[0].add(SystemProgram.transfer({ fromPubkey: user, toPubkey: unit, lamports: Math.round(+o.deposit * 1e9) }))
  const { blockhash } = await c.getLatestBlockhash()
  for (const t of txs) { t.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: CFG.priorityMicroLamports })); t.feePayer = user; t.recentBlockhash = blockhash }
  const sim = await c.simulateTransaction(new VersionedTransaction(txs[0].compileMessage()), { sigVerify: false })
  if (sim.value.err) {
    const short = (sim.value.logs || []).some((l) => /insufficient lamports|insufficient funds/i.test(l))
    throw new Error(short ? 'not enough SOL in this wallet for the lease (the coin\'s accounts, the deposit and your first buy)' : 'the lease would fail on chain: ' + JSON.stringify(sim.value.err).slice(0, 140))
  }
  note('approve the lease in your wallet')
  const back = txs.length > 1 && w.signAllTransactions ? await w.signAllTransactions(txs) : await Promise.all(txs.map((t) => w.signTransaction(t)))
  const signed = back.map((t) => Transaction.from(t.serialize({ requireAllSignatures: false, verifySignatures: false })))
  for (const t of signed) { const need = t.signatures.filter((s) => !s.signature).map((s) => s.publicKey.toBase58()); if (need.includes(config.publicKey.toBase58())) t.partialSign(config); if (need.includes(key.publicKey.toBase58())) t.partialSign(key) }
  note('sending to Solana…'); let signature
  for (const t of signed) { signature = await c.sendRawTransaction(t.serialize(), { maxRetries: 3 }); await confirmed(c, signature) }
  return { mint: key.publicKey.toBase58(), pool: M.deriveDbcPoolAddress(WSOL, key.publicKey, config.publicKey).toBase58(), signature, uri: up.uri, image: up.image }
}

globalThis.TenantLaunch = { connect, wallet, rules, raises, prepareImage, launch, config: CFG }
