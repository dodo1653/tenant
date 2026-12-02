// node x-setup.mjs connect          : prints a one-time link; open it logged in as the account and press Authorize app
// node x-setup.mjs check            : which account the building is signed in as
// node x-setup.mjs on [preEveryMin] : the landlord starts posting by itself (first post now); off stops it
// node x-setup.mjs log              : what went out
import fs from 'node:fs'
const API = process.env.API || 'https://tenant-building.trenchcounty.workers.dev', T = fs.readFileSync(new URL('./.admin-token', import.meta.url), 'utf8').trim()
const call = async (p, b) => (await fetch(API + p, { method: b ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + T, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json()
const [cmd, a] = process.argv.slice(2)
if (cmd === 'connect') console.log((await call('/admin/x/connect')).url)
if (cmd === 'check') console.log(await call('/admin/x/me'))
if (cmd === 'on') console.log(await call('/admin/x/on', { on: true, now: true, preEveryMin: +a || 60 }))
if (cmd === 'off') console.log(await call('/admin/x/on', { on: false }))
if (cmd === 'log') for (const p of (await call('/admin/x/log')).posts) console.log(new Date(p.at).toISOString().slice(5, 16), p.kind, p.tid ? 'x.com/i/status/' + p.tid : p.err, '|', p.text.replace(/\n/g, ' / '))
