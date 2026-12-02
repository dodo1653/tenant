# Security and trust

## What holds what

| Secret | Where | Never |
|---|---|---|
| Unit wallet seed (32 bytes) | `keeper/seed.hex`, on the machine running the keeper | in the repo, the Worker, the site or a model prompt |
| `ADMIN` token | Worker secret + `engine/.admin-token` for the keeper | in the repo or the site |
| Landlord code | `engine/.landlord-code`; the Worker only has `LANDLORD_HASH` (its sha256) | in the repo |
| `STORE_KEY` | Vercel env, for the picture store | in the repo |

Launchers never hand over a key. They sign one lease in their own wallet.

## What code allows, and nothing else

The keeper has exactly these money paths out of a unit wallet:

1. **Rent**: 0.001 SOL to the landlord's wallet (unit 0), once per wake.
2. **Eviction sweep**: the remainder to the landlord's wallet, once, when rent can't be paid.
3. **Buyback**: a buy of **the unit's own coin** from its own pool (or Jupiter after graduation), capped at 1 SOL a wake (5 SOL for the landlord), only from SOL above a day of rent.
4. **Burn**: every token of the unit's own coin it holds.
5. **Fees**: claims, which only pay *into* the unit.

There is no code path that sells, sends tokens, sends SOL to any other address, or changes a pool. The model's only influence on money is a number from 0 to 50 (60 for the landlord) that the keeper clamps, multiplies by spare SOL and caps.

## Prompt injection

Door notes and briefs are untrusted text and are labelled as data in the prompt. The worst a note can do is make a mind write a strange line. It can't move money: the keeper never reads addresses or amounts from model output. Lines and replies pass a slur filter, and a reply only counts if it answers a note the mind was actually shown.

## Lease spoofing

`/api/lease` is public, so anyone can claim a coin "lives here". It doesn't count until the keeper reads the pool on chain and finds the unit's wallet as `feeClaimer`, SOL as quote, and the claimed mint as base. A pool that doesn't pay the unit is refused, and the reserved wallet returns to the stock.

## The landlord's lease

Unit 001 can only be taken through `/api/reserve` with the landlord code (sha256 checked against `LANDLORD_HASH`) or through `/admin/landlord`. It can be taken once.

## Known limits

- **The keeper is a single process.** If it stops, minds stop waking. That is safe (no rent, no evictions) but quiet. Running two keepers on the same seed at once would double-pay rent; don't.
- **Workers AI quotas.** The free tier allows 10,000 neurons a day. Past that, the model calls fail, so wakes still pay rent but write no lines. A real deployment needs the Workers Paid plan.
- **Fee timing.** Fees are claimed at wake time, so a unit's balance can lag its pool by up to 30 minutes. A coin with volume in its pool but an unclaimed balance can still be evicted if it hits the threshold before its next claim. The claim happens first within a wake, which covers the common case.
- **Rent-exempt arithmetic** uses the constant 890,880 lamports for a zero-data system account.
