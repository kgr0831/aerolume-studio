// IPC for native CV inference (see ./cv/native.ts). Imported for its side effect by src/main/index.ts.
// The runtime lives in a utility process (./cv/host.ts): if it dies, pending calls reject, native stays off for the
// session and the renderer's CV core uses WebGPU/WASM instead — the app itself keeps running.
// The renderer only names registry model keys; URLs and hashes never come from the renderer.
import { app, ipcMain, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'path'

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (p: number) => void }
type Msg = { id: number; result?: unknown; error?: string; progress?: number }

let child: UtilityProcess | null = null
let crashed = ''
let seq = 0
const pending = new Map<number, Pending>()

function host(): UtilityProcess {
  if (child) return child
  const c = utilityProcess.fork(join(__dirname, 'cvHost.js'), [], {
    serviceName: 'Aerolume CV',
    env: { ...process.env, AEROLUME_MODEL_DIR: join(app.getPath('userData'), 'models') }
  })
  c.on('message', (m: Msg) => {
    const p = pending.get(m.id)
    if (!p) return
    if (m.progress !== undefined) return p.progress?.(m.progress)
    pending.delete(m.id)
    if (m.error !== undefined) p.reject(new Error(m.error))
    else p.resolve(m.result)
  })
  c.on('exit', (code) => {
    child = null
    if (code !== 0) crashed = `native CV process exited (code ${code}); using the web runtime`
    console.warn('[cv-native]', crashed || 'process exited')
    for (const p of pending.values()) p.reject(new Error(crashed || 'native CV process exited'))
    pending.clear()
  })
  return (child = c)
}

function call(op: 'info' | 'ensure' | 'run', args: unknown[], progress?: (p: number) => void): Promise<unknown> {
  if (crashed) return Promise.reject(new Error(crashed))
  return new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject, progress })
    host().postMessage({ id, op, args })
  })
}

ipcMain.handle('cv-native:info', () => (crashed ? { available: false, reason: crashed } : call('info', [])))
ipcMain.handle('cv-native:ensure', (e, key: string) =>
  call('ensure', [key], (p) => {
    if (!e.sender.isDestroyed()) e.sender.send('cv-native:progress', key, p)
  })
)
ipcMain.handle('cv-native:run', (_e, key: string, feeds: unknown) => call('run', [key, feeds]))
app.on('will-quit', () => child?.kill())
