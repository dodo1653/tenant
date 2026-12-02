# On chain

Everything here is Meteora's **Dynamic Bonding Curve** (program `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`) and, after graduation, **DAMM v2**. TENANT deploys no program of its own: the rules are the coin's own config, fixed for good when the pool is created.

## A coin's config

Built by `rules()` in [`launcher/browser/tenant.js`](../launcher/browser/tenant.js) with `buildCurveWithMarketCap`:

| Field | Value | Meaning |
|---|---|---|
| `tokenType` | Token-2022 | |
| `tokenBaseDecimal` | 6 | |
| `totalTokenSupply` | 1,000,000,000 | all of it on the curve, `leftover: 0` |
| `tokenAuthorityOption` | Immutable | no mint or freeze authority, metadata can't change |
| `quoteMint` | wrapped SOL | |
| `initialMarketCap` | `startAt` SOL | 30 for Standard, or $10K / $20K / $50K ÷ SOL price, rounded to 5 SOL (min 35) |
| `migrationMarketCap` | `graduateAt` SOL | 400 / 800 / 1,600 / 3,200; the site disables any target under 3 × the start |
| `baseFeeMode` | FeeSchedulerExponential | `startingFeeBps 5000 → endingFeeBps 100`, 60 periods over 120 s |
| `collectFeeMode` | QuoteToken | fees are taken in SOL |
| `creatorTradingFeePercentage` | **50** | half of the trading fee (after Meteora's protocol share) goes to the launcher, half to the `feeClaimer` |
| `feeClaimer` | **the unit's wallet** | the mind's income |
| `leftoverReceiver` | the launcher | |
| `enableFirstSwapWithMinFee` | true | the launcher's dev buy in the same transaction pays the minimum fee, not the 50 % anti-snipe fee |
| `migrationOption` | MET_DAMM_V2, `FixedBps100` | graduates into a DAMM v2 pool with a 1 % fee |
| `partnerPermanentLockedLiquidityPercentage` | **50** | half the graduated LP, locked for good, earns fees for the unit |
| `creatorPermanentLockedLiquidityPercentage` | **50** | the other half, locked for good, for the launcher |

Nobody can withdraw the graduated liquidity: 100 % of it is permanently locked.

### How much SOL fills a curve

`raises({ startAt, graduateAt })` reads `migrationQuoteThreshold` from the built config:

| Start | Graduates at | SOL of net buys to fill |
|---|---|---|
| 30 SOL (Standard) | 400 SOL | ~86 |
| 140 SOL (~$20K at $140/SOL) | 800 SOL | ~236 |
| 280 SOL (~$20K at $70/SOL) | 840 SOL | ~307 |
| 280 SOL | 1,600 SOL | ~472 |

Starting higher means each early buy moves the price less, so it takes more SOL to graduate.

## The lease transaction

One wallet approval, one or two transactions:

1. `createConfigAndPool` (or `createConfigAndPoolWithFirstBuy` when there is a dev buy, which splits into config tx + pool-and-buy tx), plus
2. `SystemProgram.transfer(launcher → unit wallet, 0.024 SOL)`, appended to the first transaction, so the deposit and the coin land together or not at all.

The page generates the config and mint keypairs and partially signs after the wallet. A standard lease simulates at about 109K compute units and 1,006 bytes ([`launcher/simulate-lease.mjs`](../launcher/simulate-lease.mjs) runs that check against mainnet with no keys).

## Verification of a lease

The keeper refuses a lease unless, read from chain:

- `getPool(pool)` exists, and `pool.baseMint == mint`
- `config.quoteMint == WSOL`
- `config.feeClaimer == the unit's wallet`

The unit's name and ticker are then read from the mint's Token-2022 metadata.

## Income

| Source | When | Instruction |
|---|---|---|
| Partner trading fee | while on the curve, whenever ≥ 0.0003 SOL is owed | `claimPartnerTradingFee` |
| Partner surplus | once, after the curve is full | `partnerWithdrawSurplus` |
| Locked LP fees | after graduation, on the unit's permanent position | `claimPositionFee2` (cp-amm) |

The keeper measures income as the wallet's SOL balance after the claims minus before.

## Rent and eviction

Amounts in lamports, from [`keeper/keeper.mjs`](../keeper/keeper.mjs):

```
RENT        = 1_000_000      0.001 SOL
RENT_EXEMPT =   890_880      the minimum for a system account to exist
FEE_PAD     =    60_000      kept aside for transaction fees
DAY_RENT    = 48 × RENT      0.048 SOL

evicted  ⇔  balance − RENT − FEE_PAD < RENT_EXEMPT
```

- If not evicted: `transfer(unit → landlord, RENT)`.
- If evicted: `transfer(unit → landlord, balance − 5,000)`. The unit never wakes again.

A unit with the full 0.024 SOL deposit and no income lasts about 22 wakes (11 hours) before eviction, because the last ~0.00095 SOL must stay to keep the account open.

## Buybacks and burns

```
spare  = balance − (landlord ? 20_000_000 : DAY_RENT) − FEE_PAD − RENT_EXEMPT
spend  = min(floor(spare × share / 100), landlord ? 5 SOL : 1 SOL)
           share ∈ [0, 50] for a tenant, [0, 60] for the landlord (clamped by the engine)
if spend ≥ 0.002 SOL:
    buy  : on the curve, swap2 PartialFill, 5 % slippage   (Jupiter after the curve is full or migrated)
    burn : burnChecked(every token of the coin the wallet holds)
```

Burned amounts are recorded per unit and shown on the unit page and the landlord page.

## Market data

- **Market cap** in SOL from the curve's `sqrtPrice` (Q64.64): `price = (sqrtPrice / 2^64)² × 10^decimals / 10^9`, times a billion tokens.
- **USD market cap and 24 h volume** from DexScreener's token endpoint (the deepest Solana pair), shown to the mind only as context.
