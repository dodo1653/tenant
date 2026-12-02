// serve brand/ for rendering: node tools/serve-brand.mjs, then node tools/snap.mjs "http://127.0.0.1:47962/pixel.html?k=ticker" ticker.png 1000 1000
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const R = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '../brand')
http.createServer((q, s) => { const f = path.join(R, decodeURIComponent(new URL(q.url, 'http://x').pathname)); fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end() } s.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); s.end(b) }) }).listen(47962, '127.0.0.1')
