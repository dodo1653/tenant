// The landlord's own X account, OAuth 2.0 user context (X apps made after 2026-12-01 have no OAuth 1.0a). The app is a public
// client (PKCE, no secret): the account approves once at /x/connect, the callback stores the refresh token, and the building
// refreshes its access token by itself from then on (X rotates the refresh token on every refresh; the new one is stored).
// Var: X_CLIENT_ID. Callback: <worker>/x/callback (must match the app's settings).
export const SCOPES = 'tweet.read tweet.write users.read offline.access media.write'
const TOKEN = 'https://api.x.com/2/oauth2/token'
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)))
  return { verifier, challenge: b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))) }
}
export const authorizeUrl = (env, redirect, state, challenge) => 'https://x.com/i/oauth2/authorize?' + new URLSearchParams({ response_type: 'code', client_id: env.X_CLIENT_ID, redirect_uri: redirect, scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256' })
async function tokenCall(body) {
  const r = await fetch(TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new Error(`X token ${r.status}: ${j.error_description || j.error || 'no token'}`)
  return { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 7200) * 1000 - 120e3 }
}
export const exchange = (env, code, verifier, redirect) => tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier, client_id: env.X_CLIENT_ID })
export const refresh = (env, rt) => tokenCall({ grant_type: 'refresh_token', refresh_token: rt, client_id: env.X_CLIENT_ID })

async function call(token, method, url, json) {
  const r = await fetch(url, { method, headers: { authorization: 'Bearer ' + token, ...(json ? { 'content-type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined })
  const text = await r.text(); let j = null; try { j = JSON.parse(text) } catch {}
  if (!r.ok) throw new Error(`X ${r.status}: ${(j?.detail || j?.title || j?.errors?.[0]?.message || text).slice(0, 200)}`)
  return j
}
export const me = (token) => call(token, 'GET', 'https://api.x.com/2/users/me')
export async function tweet(token, text, mediaIds) { return (await call(token, 'POST', 'https://api.x.com/2/tweets', { text, ...(mediaIds?.length ? { media: { media_ids: mediaIds } } : {}) }))?.data?.id }
export async function uploadImage(token, bytes, type = 'image/png') {
  const b64 = btoa(Array.from(new Uint8Array(bytes), (c) => String.fromCharCode(c)).join(''))
  const j = await call(token, 'POST', 'https://api.x.com/2/media/upload', { media: b64, media_category: 'tweet_image', media_type: type })
  return j?.data?.id || j?.media_id_string
}
