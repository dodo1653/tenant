// Connect @TENANTINTEL to an X app that lives on another developer account (PIN flow, OAuth 1.0a).
//   1. put the app's consumerKey + consumerSecret in .x-keys.json (the app needs Read and Write, OAuth 1.0a on, any callback URL)
//   2. node x-auth.mjs start          -> prints a link; open it while logged in as @TENANTINTEL, press Authorize, copy the PIN
//   3. node x-auth.mjs pin 1234567    -> writes the account's accessToken + accessSecret into .x-keys.json
// Nothing secret is printed.
import fs from 'node:fs'
import crypto from 'node:crypto'
const KEYS = new URL('./.x-keys.json', import.meta.url), TMP = new URL('./.x-auth-tmp.json', import.meta.url)
const k = JSON.parse(fs.readFileSync(KEYS, 'utf8'))
if (!k.consumerKey || /PASTE/.test(k.consumerKey) || !k.consumerSecret || /PASTE/.test(k.consumerSecret)) { console.log('put the app\'s consumerKey and consumerSecret in .x-keys.json first'); process.exit(1) }
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
function header(method, url, extra, tokenSecret = '') {
  const o = { oauth_consumer_key: k.consumerKey, oauth_nonce: crypto.randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_version: '1.0', ...extra }
  const params = Object.keys(o).sort().map((x) => `${enc(x)}=${enc(o[x])}`).join('&')
  o.oauth_signature = crypto.createHmac('sha1', `${enc(k.consumerSecret)}&${enc(tokenSecret)}`).update(`${method}&${enc(url)}&${enc(params)}`).digest('base64')
  return 'OAuth ' + Object.keys(o).sort().map((x) => `${enc(x)}="${enc(o[x])}"`).join(', ')
}
const [cmd, pin] = process.argv.slice(2)
if (cmd === 'start') {
  const url = 'https://api.x.com/oauth/request_token', r = await fetch(url, { method: 'POST', headers: { authorization: header('POST', url, { oauth_callback: 'oob' }) } }), t = await r.text()
  if (!r.ok) { console.log('X refused:', r.status, t.slice(0, 200)); process.exit(1) }
  const q = new URLSearchParams(t); fs.writeFileSync(TMP, JSON.stringify({ token: q.get('oauth_token'), secret: q.get('oauth_token_secret') }))
  console.log('Open this while logged in as @TENANTINTEL, press Authorize app, then run: node x-auth.mjs pin <the PIN>\n\nhttps://api.x.com/oauth/authorize?oauth_token=' + q.get('oauth_token'))
} else if (cmd === 'pin' && pin) {
  const s = JSON.parse(fs.readFileSync(TMP, 'utf8')), url = 'https://api.x.com/oauth/access_token'
  const r = await fetch(url, { method: 'POST', headers: { authorization: header('POST', url, { oauth_token: s.token, oauth_verifier: pin.trim() }, s.secret) } }), t = await r.text()
  if (!r.ok) { console.log('X refused:', r.status, t.slice(0, 200)); process.exit(1) }
  const q = new URLSearchParams(t); k.accessToken = q.get('oauth_token'); k.accessSecret = q.get('oauth_token_secret')
  fs.writeFileSync(KEYS, JSON.stringify(k, null, 2)); fs.rmSync(TMP, { force: true })
  console.log(`connected @${q.get('screen_name')}. Keys saved to .x-keys.json; now: node set-x-keys.mjs`)
} else console.log('usage: node x-auth.mjs start | pin <PIN>')
