// Native CV inference for the renderer's CV core: ONNX Runtime for Node in the main process, on the real GPU.
// Windows: DirectML on the fastest adapter (probed once: on Optimus laptops adapter 0 is the iGPU and DirectML
// ignores performance preferences), macOS: CoreML, then ORT's native WebGPU, then CPU.
// Only raw-file models listed in the shared registry (models.ts) can be downloaded: from huggingface.co into
// <modelDir>/<key>/<file>, streamed, SHA-256 verified, renamed into place only when the hash matches.
// Pure Node (no electron import) so tests can drive it directly; src/main/cvNative.ts wires it to IPC.

import { createHash } from 'crypto'
import { createReadStream, createWriteStream, promises as fs } from 'fs'
import { dirname, join } from 'path'
import { MODELS, type ModelSpec } from '../../renderer/src/core/cv/models'

type Ort = typeof import('onnxruntime-node')
type Session = import('onnxruntime-node').InferenceSession
type EP = NonNullable<
  import('onnxruntime-node').InferenceSession.SessionOptions['executionProviders']
>[number]
export interface Feed {
  data: Float32Array
  dims: number[]
}
export interface NativeInfo {
  available: boolean
  backend?: string
  version?: string
  reason?: string
  cached?: string[]
  unsupported?: string[]
}

/**
 * Models that must not run natively on a platform. macOS: MangaLineExtraction aborts the process inside ONNX Runtime
 * (CoreML session, CPU Where kernel -> allocator trap; reproduced on Apple-silicon CI and an M1 Pro), so it runs
 * on WebGPU/Metal in the renderer instead. animeseg runs fine on CoreML.
 */
const UNSUPPORTED: Partial<Record<NodeJS.Platform, string[]>> = { darwin: ['mangaline'] }

export interface NativeCv {
  info(): Promise<NativeInfo>
  ensure(key: string, onProgress?: (p: number) => void): Promise<void>
  run(key: string, feeds: Record<string, Feed>): Promise<Record<string, Feed>>
  verify(key: string): Promise<boolean>
  backend(): string
}

export function createNativeCv(o: {
  modelDir: string
  platform?: NodeJS.Platform
  fetch?: typeof fetch
  log?: (...a: unknown[]) => void
}): NativeCv {
  const platform = o.platform ?? process.platform
  const log = o.log ?? ((...a: unknown[]) => console.log('[cv-native]', ...a))
  const settingsFile = join(o.modelDir, 'native.json')
  let ortP: Promise<Ort> | null = null
  const lib = (): Promise<Ort> => (ortP ??= import('onnxruntime-node') as Promise<Ort>)
  let dmlDevice: number | null = null
  let backend = platform === 'win32' ? 'dml' : platform === 'darwin' ? 'coreml' : 'webgpu'

  const unsupported = UNSUPPORTED[platform] ?? []
  const spec = (key: string): ModelSpec => {
    const s = (MODELS as Record<string, ModelSpec>)[key]
    if (!s?.file || !s.sha256 || !s.native || unsupported.includes(key))
      throw new Error(`model ${key} is not available natively`)
    return s
  }
  const pathOf = (s: ModelSpec): string => join(o.modelDir, s.key, s.file!)
  const exists = (p: string): Promise<boolean> =>
    fs.stat(p).then(
      () => true,
      () => false
    )

  async function info(): Promise<NativeInfo> {
    try {
      const ort = await lib()
      const cached: string[] = []
      for (const s of Object.values(MODELS))
        if (s.native && !unsupported.includes(s.key) && (await exists(pathOf(s)))) cached.push(s.key)
      return {
        available: true,
        backend: dmlDevice === null ? backend : `dml#${dmlDevice}`,
        version: ort.env.versions?.node,
        cached,
        unsupported
      }
    } catch (e) {
      return { available: false, reason: String(e) }
    }
  }

  const downloads = new Map<string, Promise<void>>()
  function ensure(key: string, onProgress?: (p: number) => void): Promise<void> {
    const s = spec(key)
    let p = downloads.get(key)
    if (!p) {
      p = (async () => {
        const file = pathOf(s)
        if (await exists(file)) return
        await fs.mkdir(dirname(file), { recursive: true })
        const url = `https://huggingface.co/${s.id}/resolve/main/${s.file}`
        log('download', url)
        const r = await (o.fetch ?? fetch)(url)
        if (!r.ok || !r.body) throw new Error(`download ${s.file}: status ${r.status}`)
        const total = Number(r.headers.get('content-length')) || s.sizeMB.wasm * 1e6
        const hash = createHash('sha256')
        const part = file + '.part'
        const out = createWriteStream(part)
        let got = 0
        const reader = r.body.getReader()
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            hash.update(value)
            got += value.length
            if (!out.write(value)) await new Promise<void>((res) => out.once('drain', () => res()))
            onProgress?.(Math.min(1, got / total))
          }
        } finally {
          await new Promise<void>((res) => out.end(() => res()))
        }
        const hex = hash.digest('hex')
        if (hex !== s.sha256) {
          await fs.rm(part, { force: true })
          throw new Error(`sha256 mismatch for ${s.file}`)
        }
        await fs.rename(part, file)
      })()
      downloads.set(key, p)
      p.catch(() => downloads.delete(key))
    }
    return p
  }

  const zeroFeeds = (ort: Ort, s: Session): Record<string, import('onnxruntime-node').Tensor> =>
    Object.fromEntries(
      s.inputNames.map((n, i) => {
        const m = s.inputMetadata[i] as { shape?: Array<number | string> }
        const dims = (m.shape ?? [1, 3, 512, 512]).map((d) =>
          typeof d === 'number' && d > 0 ? d : 512
        )
        return [
          n,
          new ort.Tensor('float32', new Float32Array(dims.reduce((a, b) => a * b, 1)), dims)
        ]
      })
    )

  async function loadSettings(): Promise<void> {
    try {
      const j = JSON.parse(await fs.readFile(settingsFile, 'utf8'))
      if (typeof j.dmlDevice === 'number') dmlDevice = j.dmlDevice
    } catch {
      /* first run */
    }
  }

  /** Windows: time every DirectML adapter on this model once and keep the fastest (the discrete GPU). */
  async function probeDml(
    ort: Ort,
    file: string
  ): Promise<{ session: Session; device: number } | null> {
    let best: { session: Session; device: number; ms: number } | null = null
    for (let id = 0; id < 4; id++) {
      let s: Session
      try {
        s = await ort.InferenceSession.create(file, opts({ name: 'dml', deviceId: id }))
      } catch {
        break // no adapter with this index
      }
      try {
        const feeds = zeroFeeds(ort, s)
        await s.run(feeds)
        const t = performance.now()
        await s.run(feeds)
        const ms = performance.now() - t
        log(`dml adapter ${id}: ${ms.toFixed(0)} ms`)
        if (!best || ms < best.ms) {
          if (best) await best.session.release()
          best = { session: s, device: id, ms }
        } else await s.release()
      } catch (e) {
        log(`dml adapter ${id} failed`, String(e).slice(0, 120))
        await s.release()
      }
    }
    if (!best) return null
    dmlDevice = best.device
    await fs.mkdir(o.modelDir, { recursive: true })
    await fs.writeFile(settingsFile, JSON.stringify({ dmlDevice }))
    return best
  }

  /** no CPU memory arena / pattern planning: the arena grows in large aligned blocks, and on macOS one such
   *  allocation aborted the process (ORT BFCArena::Extend under Chromium's allocator). Plain allocations instead. */
  const opts = (ep: EP): import('onnxruntime-node').InferenceSession.SessionOptions => ({
    executionProviders: [ep],
    logSeverityLevel: 3,
    enableCpuMemArena: false,
    enableMemPattern: false
  })

  const sessions = new Map<string, Promise<{ session: Session; backend: string }>>()
  /** providers that failed at run time for a model (e.g. a DirectML kernel error): skipped on the retry */
  const failed = new Map<string, Set<string>>()
  function session(key: string): Promise<{ session: Session; backend: string }> {
    let p = sessions.get(key)
    if (!p) {
      p = (async () => {
        const ort = await lib()
        const file = pathOf(spec(key))
        await loadSettings()
        const chain: Array<{ ep: EP; name: string }> = []
        if (platform === 'win32') {
          if (failed.get(key)?.has('dml')) {
            /* DirectML failed on this model: next provider */
          } else if (dmlDevice === null) {
            const probed = await probeDml(ort, file)
            if (probed) return { session: probed.session, backend: `dml#${probed.device}` }
          } else chain.push({ ep: { name: 'dml', deviceId: dmlDevice }, name: `dml#${dmlDevice}` })
        }
        if (platform === 'darwin') chain.push({ ep: 'coreml', name: 'coreml' })
        chain.push({ ep: 'webgpu', name: 'webgpu' }, { ep: 'cpu', name: 'cpu' })
        let err: unknown = new Error(`${key}: no native provider left`)
        for (const c of chain) {
          if (failed.get(key)?.has(c.name.replace(/#.*/, ''))) continue
          try {
            const s = await ort.InferenceSession.create(file, opts(c.ep))
            return { session: s, backend: c.name }
          } catch (e) {
            err = e
            log(`${key} on ${c.name} failed`, String(e).slice(0, 120))
          }
        }
        throw err
      })()
      sessions.set(key, p)
      p.catch(() => sessions.delete(key))
    }
    return p
  }

  async function run(key: string, feeds: Record<string, Feed>): Promise<Record<string, Feed>> {
    await ensure(key)
    const ort = await lib()
    const tensors = Object.fromEntries(
      Object.entries(feeds).map(([n, f]) => [n, new ort.Tensor('float32', f.data, f.dims)])
    )
    for (;;) {
      const { session: s, backend: b } = await session(key)
      try {
        const out = await s.run(tensors)
        backend = b
        return Object.fromEntries(
          Object.entries(out).map(([n, t]) => [
            n,
            { data: t.data as Float32Array, dims: [...t.dims] }
          ])
        )
      } catch (e) {
        const name = b.replace(/#.*/, '')
        log(`${key} failed on ${b}, trying the next provider`, String(e).slice(0, 160))
        sessions.delete(key)
        await s.release().catch(() => undefined)
        if (name === 'cpu') throw e
        failed.set(key, new Set([...(failed.get(key) ?? []), name]))
      }
    }
  }

  /** SHA-256 of a downloaded file (diagnostics). */
  const verify = async (key: string): Promise<boolean> => {
    const s = spec(key)
    const h = createHash('sha256')
    await new Promise<void>((res, rej) =>
      createReadStream(pathOf(s))
        .on('data', (d) => h.update(d))
        .on('end', () => res())
        .on('error', rej)
    )
    return h.digest('hex') === s.sha256
  }

  return { info, ensure, run, verify, backend: (): string => backend }
}
