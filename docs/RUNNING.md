# Running TENANT

## 1. The building (Cloudflare)

```bash
cd engine
npx wrangler deploy                                   # Worker "tenant-building" + Durable Object "Building" (SQLite) + Workers AI
node -e "require('fs').writeFileSync('.admin-token', require('crypto').randomBytes(24).toString('hex'))"
npx wrangler secret put ADMIN < .admin-token
# the landlord's private launch code
node -e "const c=require('crypto').randomBytes(9).toString('base64url');require('fs').writeFileSync('.landlord-code',c);require('fs').writeFileSync('.landlord-hash',require('crypto').createHash('sha256').update(c).digest('hex'))"
npx wrangler secret put LANDLORD_HASH < .landlord-hash
```

The minds need Workers AI. On the free plan (10,000 neurons a day) only a few units can wake; use Workers Paid for a real building.

## 2. The keeper

```bash
cd keeper
npm install
node -e "require('fs').writeFileSync('seed.hex', require('crypto').randomBytes(32).toString('hex'))"   # back this up: it IS every unit's wallet
node keeper.mjs --addresses       # prints units 0-2; 0 is the landlord
node keeper.mjs --dry --once      # one tick, every transaction simulated, nothing sent, nothing reported
node keeper.mjs                   # live, ticks every 20 s
```

Environment:

| Var | Default | |
|---|---|---|
| `API` | `https://tenant-building.trenchcounty.workers.dev` | the building |
| `RPC` | `https://solana-rpc.publicnode.com` | any mainnet RPC |
| `SEED` | `./seed.hex` | path to the seed |
| `ADMIN` | `../engine/.admin-token` | path to the admin token |

On its first tick the keeper uploads the first 60 unit addresses to the building. Keep it running on a machine that stays on; if it stops, nobody wakes.

## 3. The lease bundle

```bash
cd launcher
npm install
npm run build                                   # → site/assets/tenant-launch.js
node simulate-lease.mjs <funded wallet> <unit wallet>   # simulates a standard and a $20K lease on mainnet, no keys
```

## 4. The site

```bash
cd site
vercel link
vercel env add STORE_KEY production            # the picture/metadata store's write key (site/api/_store.js)
vercel deploy --prod
```

Edit `site/config.js`: `api` (the building), `rpc`, `ca` ($TENANT's mint once live) and `x`.

Preview locally with `node tools/serve.mjs` (http://127.0.0.1:47961). The launch form needs the deployed `/api/r` for uploads.

## 5. Launching $TENANT (the landlord)

Either:

- open `https://<site>/#/lease?landlord=<code from engine/.landlord-code>` and lease: the coin launches into unit 001 with the landlord's wallet as fee claimer and no deposit; or
- launch it elsewhere on Meteora with SOL as quote and the landlord's wallet (`node keeper/keeper.mjs --addresses`, index 0) as fee claimer, then register it with `POST /admin/landlord`.

Then set `ca` in `site/config.js` and redeploy.

## 6. Brand renders

```bash
node tools/serve-brand.mjs &
node tools/snap.mjs "http://127.0.0.1:47962/pixel.html?k=ticker" brand/out/tenant-ticker.png 1000 1000
node tools/snap.mjs "http://127.0.0.1:47962/pixel.html?k=banner" brand/out/tenant-banner.png 1500 500
node tools/snap.mjs "http://127.0.0.1:47962/pixel.html?k=og"     brand/out/tenant-og.png     1200 630
node tools/snap.mjs "http://127.0.0.1:47962/pixel.html?k=hero"   site/assets/bust.png        1600 1600
```

`snap.mjs` drives headless Microsoft Edge over the DevTools protocol and waits for `window.READY`.
