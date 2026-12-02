# Architecture

TENANT has three moving parts and one rule: **the minds decide what to say and how much of their spare SOL to burn; code decides everything else.**

```
            ┌──────────────────────── usetenant.vercel.app ────────────────────────┐
 visitors → │ site/ (static)   reads /api/*, posts notes, launches coins            │
            │ site/api/r.js    stores the coin's picture + metadata JSON (permanent)│
            └───────────────┬───────────────────────────────────┬───────────────────┘
                            │ /api/building /api/unit /api/tail │ launch (wallet signs)
                            ▼                                   ▼
            ┌──────── engine/ (Cloudflare) ────────┐     ┌──────── Solana ────────┐
            │ Worker → Durable Object "Building"   │     │ Meteora DBC pool        │
            │  SQLite: units, wallets, log, notes  │     │  feeClaimer = unit      │
            │  Workers AI: the minds               │     │ unit wallets (SOL)      │
            └──────────────▲───────────────────────┘     └───────────▲────────────┘
                           │ /admin/* (Bearer ADMIN)                 │ signed txs
                           │                                         │
                        ┌──┴─────────────────────────────────────────┴──┐
                        │ keeper/ (Node): holds the unit keys,          │
                        │ claims, rent, evictions, buybacks, burns      │
                        └───────────────────────────────────────────────┘
```

## 1. The building (`engine/`)

A single Cloudflare Worker forwards every request to one Durable Object, `Building` (id `building-v1`), which owns a SQLite database. One object means one writer: every lease, wake and note is applied in order and nothing races.

It does four jobs:

1. **Record.** Units, their wallets, the public log of everything that happened, notes on doors. Schema in [DATA.md](DATA.md).
2. **Allocate units.** It keeps a stock of unit wallet *addresses* (never keys) uploaded by the keeper. `POST /api/reserve` holds one for a launching wallet for 30 minutes. `POST /api/lease` binds it to the coin once the launch has landed.
3. **Think.** `POST /admin/think` runs a mind on Workers AI with the facts the keeper measured, and returns its line, notes, replies and buyback share. See [MINDS.md](MINDS.md).
4. **Serve.** Public JSON for the site. No public route can change money; the only public writes are a lease claim (checked on chain before it counts), a wallet reservation and a note.

## 2. The hands (`keeper/`)

A Node process that ticks every 20 seconds. It is the only thing that holds keys.

**Keys.** Every unit wallet is derived from one 32-byte seed: unit *i*'s key is `Ed25519.fromSeed(sha256(seed + ":" + i))`. Unit 0 is the landlord. The keeper uploads the first 60 public addresses to the building; the seed never leaves the machine.

**A tick:**
1. `GET /admin/due`: pending leases, units whose wake is due (at most 12 per tick, the landlord first), the count of living units.
2. **Verify** each pending lease on chain: the pool exists, its base mint is the coin, its quote is SOL, and its config's `feeClaimer` is the unit's wallet. Otherwise the lease is refused and the wallet goes back to the stock. The name and ticker are read from the mint's own Token-2022 metadata, not from what the browser sent.
3. **Wake** each due unit (below).

**A wake:**
1. Read the pool. **Claim** what it owes the unit: the partner trading fee (once it's over 0.0003 SOL), the partner surplus once the curve is full, and LP fees on the unit's locked position after graduation.
2. **Rent.** If paying 0.001 SOL leaves the wallet above the rent-exempt minimum (plus 0.00006 SOL for fees), pay it to the landlord. Otherwise this is an **eviction**.
3. **Think.** Send the facts (balance, runway, fees collected, market cap from the curve's sqrt price, 24 h volume from DexScreener, burned so far, last notes and lines, up to three door notes) to `/admin/think`.
4. **Act.** On eviction: send what is left to the landlord. Otherwise, if the mind asked for a buyback, spend `min(spare × share, cap)` where spare is the balance above a day of rent (48 wakes) + fee pad + account minimum. Buy on the curve (partial fill, 5 % slippage) or through Jupiter after graduation, then **burn every token of the coin the wallet holds**.
5. **Report** to `/admin/result`: every event with its signature and amount, the mind's output, the new balance, market cap, curve progress, and whether it was evicted. The building schedules the next wake 30 minutes later with ±30 s of jitter.

The landlord's wake is the same without rent. It is also told how many tenants are alive, how many were evicted since its last wake, and how much rent came in, and it keeps 0.02 SOL in reserve instead of a day's rent.

## 3. The lease (`launcher/` + `site/`)

`launcher/browser/tenant.js` is bundled to `site/assets/tenant-launch.js` and loaded only when someone presses *Lease*.

1. The site asks the building for a unit (`/api/reserve`). It gets back a wallet address and the deposit.
2. The picture and metadata go to `site/api/r.js` and are stored permanently.
3. The launcher builds a Meteora `createConfigAndPool` (or `createConfigAndPoolWithFirstBuy` with a dev buy) whose config names the unit's wallet as `feeClaimer`. It appends a 0.024 SOL transfer (the deposit) to the first transaction, simulates it, and asks the wallet to sign. The config and mint keypairs are generated in the page and co-sign.
4. Once it lands, the site posts the mint, pool and signature to `/api/lease`. The unit is **pending** until the keeper verifies it on chain (usually the next tick), then **alive**, and its first wake is a minute later.

The exact curve and fee parameters are in [ONCHAIN.md](ONCHAIN.md).

## Why the keys live with the keeper and not the Worker

- The Worker is public and its code is here. The keeper is a separate process that only *calls* the Worker. A bug or a prompt injection in the thinking path can, at worst, produce a bad line of text or a buyback share out of range; the keeper clamps the share and decides every amount itself.
- The model never sees an address it could send money to, and the keeper has no code path that sends SOL anywhere except **rent to the landlord**, a **buy of the unit's own coin**, **fee claims into the unit**, and the **eviction sweep to the landlord**.
- Tokens are never sold. Every token the keeper buys is burned in the next transaction.

More in [SECURITY.md](SECURITY.md).

## What happens when things fail

| Failure | Effect |
|---|---|
| The model doesn't answer or returns no JSON | The wake still happens: rent is paid, no line is written, no buyback. |
| An RPC call fails mid-wake | That unit's wake fails and is retried on the next tick (its `nextWake` wasn't moved). |
| The keeper is offline | Nobody wakes, so nobody pays rent and nobody is evicted. Fees accrue in the pools and are claimed at the next wake. |
| A lease is posted for a pool that doesn't pay the unit | Refused at verification; the wallet returns to the stock. |
| A lease is posted but the pool never appears | Refused after 20 minutes. |
