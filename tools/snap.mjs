// node snap.mjs <url> <out.png> [w] [h]: open a page in headless Edge (GPU on), wait for window.READY, save a PNG of the viewport
import fs from 'node:fs'; import { spawn } from 'node:child_process'
const [url, out, w = '1000', h = '1000'] = process.argv.slice(2), PORT = 9620 + Math.floor(Math.random() * 60), dir = process.env.TEMP + '/edge-snap-' + PORT
const proc = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, '--hide-scrollbars', '--ignore-gpu-blocklist', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let tg
for (let i = 0; i < 60; i++) { try { tg = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tg.length) break } catch {} await sleep(200) }
const ws = new WebSocket(tg.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r))
let id = 0; const pend = new Map(), errs = []
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 300)) }
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url })
for (let i = 0; i < 100; i++) { const r = await send('Runtime.evaluate', { expression: 'window.READY === true', returnByValue: true }); if (r.result?.result?.value) break; await sleep(200) }
await sleep(400)
const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(out, Buffer.from(r.result.data, 'base64'))
if (errs.length) console.log('errors', errs.join('\n'))
ws.close(); spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} process.exit(0) }, 800)
