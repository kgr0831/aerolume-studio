// Verify the deployed web demo in a real browser (Edge/Chrome headless via the DevTools protocol):
//   node tests/web/pagecheck.mjs <browser.exe> <url> <out.png> <out.json>
// Loads the page, plays the Seoul demo in the simulator, saves a screenshot and the in-page assertions.
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [exe, url, png, json] = process.argv.slice(2)
const port = 9300 + Math.floor(Math.random() * 500)
const profile = mkdtempSync(join(tmpdir(), 'pagecheck-'))
const browser = spawn(exe, [`--headless=new`, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let target
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200)
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page') } catch { /* starting */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let seq = 0
const pending = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id) })
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
try {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })
  await sleep(8000)
  const expr = `(async()=>{localStorage.setItem('onboarded','1');const a=window.__aerolume;await a.loadSeoulDemo();a.useStudio.setState({screen:'simulate',playing:true});a.clock.t=150;const s=a.useStudio.getState();return JSON.stringify({href:location.href,ua:navigator.userAgent.slice(0,80),platform:window.api.platform,drones:s.plan&&s.plan.droneCount,violations:s.metrics&&s.metrics.violations.length,sites:s.siteIds,webgpu:'gpu' in navigator})})()`
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  await sleep(20000)
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(png, Buffer.from(shot.result.data, 'base64'))
  writeFileSync(json, r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails ?? r))
} finally {
  ws.close()
  browser.kill()
}
