// node set-x-keys.mjs: reads .x-keys.json { "consumerKey", "consumerSecret", "accessToken", "accessSecret" } and stores each as a
// Worker secret (X_CK, X_CS, X_AT, X_AS). Nothing is printed. Delete .x-keys.json afterwards if you like; the Worker keeps them.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process'
const k = JSON.parse(fs.readFileSync(new URL('./.x-keys.json', import.meta.url), 'utf8'))
const map = { X_CK: k.consumerKey, X_CS: k.consumerSecret, X_AT: k.accessToken, X_AS: k.accessSecret }
for (const [name, v] of Object.entries(map)) {
  if (!v || /PASTE/.test(v)) { console.log(name, 'missing in .x-keys.json'); process.exit(1) }
  const r = spawnSync('npx', ['-y', 'wrangler@4', 'secret', 'put', name], { input: String(v).trim(), encoding: 'utf8', shell: true })
  console.log(name, r.status === 0 ? 'stored' : 'FAILED')
}
