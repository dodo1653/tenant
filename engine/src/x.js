// The landlord's own X account. OAuth 1.0a user context (the account's app keys + access token, Read and Write), signed with
// WebCrypto. Secrets: X_CK, X_CS (the app's consumer key/secret), X_AT, X_AS (the account's access token/secret).
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)))))
}
// form = url-encoded body params that are part of the signature (v1.1 form posts); JSON bodies are not signed
async function authHeader(env, method, url, form = {}) {
  const u = new URL(url), o = { oauth_consumer_key: env.X_CK, oauth_nonce: crypto.randomUUID().replace(/-/g, ''), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: env.X_AT, oauth_version: '1.0' }
  const all = { ...o, ...form }; for (const [k, v] of u.searchParams) all[k] = v
  const params = Object.keys(all).sort().map((k) => `${enc(k)}=${enc(all[k])}`).join('&')
  const base = `${method.toUpperCase()}&${enc(u.origin + u.pathname)}&${enc(params)}`
  o.oauth_signature = await hmac(`${enc(env.X_CS)}&${enc(env.X_AS)}`, base)
  return 'OAuth ' + Object.keys(o).sort().map((k) => `${enc(k)}="${enc(o[k])}"`).join(', ')
}
export const xReady = (env) => !!(env.X_CK && env.X_CS && env.X_AT && env.X_AS)
async function call(env, method, url, { json, form } = {}) {
  const headers = { authorization: await authHeader(env, method, url, form || {}) }
  let body
  if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(json) }
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = Object.entries(form).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&') }
  const r = await fetch(url, { method, headers, body }), text = await r.text()
  let j = null; try { j = JSON.parse(text) } catch {}
  if (!r.ok) throw new Error(`X ${r.status}: ${(j?.detail || j?.title || j?.errors?.[0]?.message || text).slice(0, 200)}`)
  return j
}
export const me = (env) => call(env, 'GET', 'https://api.x.com/2/users/me')
export async function tweet(env, text, mediaIds) {
  const j = await call(env, 'POST', 'https://api.x.com/2/tweets', { json: { text, ...(mediaIds?.length ? { media: { media_ids: mediaIds } } : {}) } })
  return j?.data?.id
}
// a picture (bytes) for a tweet: X's v2 media upload, one shot for small images
export async function uploadImage(env, bytes, type = 'image/png') {
  const b64 = btoa(Array.from(new Uint8Array(bytes), (c) => String.fromCharCode(c)).join(''))
  const j = await call(env, 'POST', 'https://api.x.com/2/media/upload', { json: { media: b64, media_category: 'tweet_image', media_type: type } })
  return j?.data?.id || j?.media_id_string
}
// the profile: v1.1 endpoints (form-encoded, signed)
export const setBio = (env, description, name, url) => call(env, 'POST', 'https://api.x.com/1.1/account/update_profile.json', { form: { description, ...(name ? { name } : {}), ...(url ? { url } : {}) } })
export async function setPictures(env, avatarB64, bannerB64) {
  if (avatarB64) await call(env, 'POST', 'https://api.x.com/1.1/account/update_profile_image.json', { form: { image: avatarB64 } })
  if (bannerB64) await call(env, 'POST', 'https://api.x.com/1.1/account/update_profile_banner.json', { form: { banner: bannerB64 } })
}
