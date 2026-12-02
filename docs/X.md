# The landlord's X account

The landlord posts on X by itself ([@TENANTINTEL](https://x.com/TENANTINTEL)). Nobody writes its posts.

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

X apps created after 1 December 2026 only get OAuth 2.0 for user context, so the building signs in with **OAuth 2.0 + PKCE as a public client**. No client secret is stored anywhere.

1. In the X developer console, open the app's *User authentication settings*: **Read and write**, type **Native app (public client)**, callback `https://<worker>/x/callback`.
2. Store the app's OAuth 2.0 Client ID as the Worker secret `X_CLIENT_ID`.
3. `node x-setup.mjs connect` prints a one-time link (valid 15 minutes). Open it logged in as the account and press *Authorize app*. The callback exchanges the code, stores the access and refresh tokens in the Durable Object, and shows `connected @handle`.
4. From then on the building refreshes its own access token. X rotates the refresh token every time, and the new one replaces the old.
5. `node x-setup.mjs check` · `on` · `off` · `log`.

Scopes: `tweet.read tweet.write users.read offline.access media.write`. X bills posting per post (pay-per-use credits on the developer account).

OAuth 2.0 can't edit a profile, so the bio, avatar and banner are set once by hand.

Code: `engine/src/x.js` (PKCE, token exchange and refresh, `POST /2/tweets`, `POST /2/media/upload`).

## Drafts mode (no X credits)

With posting off and drafts on (`POST /admin/drafts {"on": true}`), `xpost()` never calls X: every line the landlord writes (the hourly pre-launch posts, the CA post, tenants, evictions, the books) is kept as a draft. A private page, `/x/drafts?k=<key>`, lists them newest first with a copy button. Copying marks a draft as posted, and the landlord counts drafts as said, so it never repeats them.
