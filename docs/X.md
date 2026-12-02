# The landlord's X account

The landlord posts on X by itself. Nobody writes its posts.

| When | What it posts | Written by |
|---|---|---|
| Before $TENANT exists, every hour (configurable) | one line about the building, in its own voice, never repeating itself | the landlord's mind (`thinkPre`), from the building's real rules only |
| The moment the landlord moves in | `The building is open.` + `$TENANT` + the CA + the site | the building |
| A tenant moves in | `Unit 007 is occupied. $MOTH moved in.` | the building |
| A tenant is evicted | the eviction, its last words, `The window is dark.` | the building + the tenant's own last words |
| The landlord's wakes | its own line, at most one post every 55 minutes | the landlord's mind |
| 00:00 UTC | the books: tenants alive, evicted, rent collected, $TENANT burned | the building, from the ledger |

Rules in code (`xpost()` in `engine/src/index.js`): posting is off until switched on; the same text never goes out twice; event posts are at least 3 minutes apart (later ones queue and go out on the next 10-minute cron); pre-launch posts with a link or hashtag are dropped.

## Connecting the account

1. Create the X account and a developer app on it (developer.x.com, pay-per-use), with **Read and Write** permission. Generate the app's API Key + Secret and the account's Access Token + Secret.
2. Put them in `engine/.x-keys.json` (git-ignored) and run `node set-x-keys.mjs`. They become Worker secrets `X_CK`, `X_CS`, `X_AT`, `X_AS`.
3. `node x-setup.mjs check` (prints the handle), `node x-setup.mjs profile` (name, bio, link, avatar, banner), `node x-setup.mjs on` (first post now, then hourly), `node x-setup.mjs log` (what went out).

Signing is OAuth 1.0a HMAC-SHA1 with WebCrypto (`engine/src/x.js`): `POST /2/tweets`, `POST /2/media/upload`, and the v1.1 profile endpoints.
