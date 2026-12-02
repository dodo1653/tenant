// node simulate-lease.mjs <funded wallet> <unit wallet>: builds a real lease (config + pool + deposit) and asks mainnet to simulate it.
// No key is used and nothing is sent: it proves the transaction is valid for a standard start and for a $20K start.
import { Connection, PublicKey, Keypair, SystemProgram, VersionedTransaction } from '@solana/web3.js'
import * as M from '@meteora-ag/dynamic-bonding-curve-sdk'
globalThis.window = globalThis
const { rules, raises } = await import('./browser/tenant.js')
const c = new Connection(process.env.RPC || 'https://api.mainnet-beta.solana.com', 'confirmed'), cl = new M.DynamicBondingCurveClient(c, 'confirmed')
const [owner, unitArg] = process.argv.slice(2); if (!owner || !unitArg) { console.log('usage: node simulate-lease.mjs <funded wallet> <unit wallet>'); process.exit(1) }
const user = new PublicKey(owner), unit = new PublicKey(unitArg), WSOL = new PublicKey('So11111111111111111111111111111111111111112')
for (const [s, g] of [[30, 400], [280, 840]]) {
  const key = Keypair.generate(), config = Keypair.generate()
  const t = await cl.partner.createConfigAndPool({ ...rules({ startAt: s, graduateAt: g }), config: config.publicKey, feeClaimer: unit, leftoverReceiver: user, quoteMint: WSOL, payer: user, preCreatePoolParam: { name: 'Test', symbol: 'TEST', uri: 'https://example.com/m.json', poolCreator: user, baseMint: key.publicKey } })
  t.add(SystemProgram.transfer({ fromPubkey: user, toPubkey: unit, lamports: 24_000_000 })); t.feePayer = user; t.recentBlockhash = (await c.getLatestBlockhash()).blockhash
  const sim = await c.simulateTransaction(new VersionedTransaction(t.compileMessage()), { sigVerify: false, replaceRecentBlockhash: true })
  console.log(`start ${s} SOL -> graduate ${g} SOL (fills after ~${raises({ startAt: s, graduateAt: g }).toFixed(0)} SOL):`, sim.value.err ? 'FAIL ' + JSON.stringify(sim.value.err) : `ok, ${sim.value.unitsConsumed} CU`)
}
