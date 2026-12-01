// Model runtime: transformers.js / ONNX Runtime (WebGPU -> WASM; CPU when run under Node for the e2e check)
// + the segmentation pipeline with its classic fallback. Framework-free apart from transformers.js; used by
// cv.worker.ts and by tests/cv/ml.e2e.test.ts.

import * as transformers from '@huggingface/transformers'
import type { ShapeTarget } from '../../../../shared/types'
import { composeOutline, illustrationScore, type Lines } from './lines'
import { MODELS, resolveModel, type ModelKey, type ModelSpec } from './models'
import { prepareNet, type Feed } from './nets'
import { alphaMask, cleanMask, flatBackground, resizeNearest, type Img, type Mask } from './raster'
import { pickSubject, segmentClassic, type Candidate } from './target'

export type Pipeline = 'auto' | 'subject' | 'prompt' | 'lineart' | 'classic'
export interface PromptPoint {
  /** 0..1 of image width, left to right */
  x: number
  /** 0..1 of image height, top to bottom */
  y: number
  /** 1 = foreground, 0 = background */
  label: 0 | 1
}
export interface WorkerOpts {
  pipeline: Pipeline
  points?: PromptPoint[]
  depth?: boolean
  maxPoints?: number
  threshold?: 'otsu' | 'adaptive'
  /** registry overrides; defaults: subject 'sam' (auto box prompt), prompt 'sam', depth 'depth' */
  models?: { subject?: ModelKey; depth?: ModelKey; prompt?: ModelKey; silhouette?: ModelKey }
  allowNonCommercial?: boolean
  /** line art: 0 = only bold, long strokes .. 1 = every faint/short stroke (default 0.5) */
  lineDetail?: number
}

/** ShapeTarget meta plus a short Korean, user-facing reason when a model could not be used (else absent). */
export type CvMeta = ShapeTarget['meta'] & {
  warning?: string
  /** where each net ran, e.g. 'animeseg@native:dml#1 mangaline@native:dml#1' (contract `device` has no 'native') */
  backend?: string
}
export interface CapModel {
  key: ModelKey
  id: string
  task: string
  sizeMB: number
  cached: boolean
  license: string
  commercial: boolean
  note?: string
}

type Device = 'webgpu' | 'wasm'
export type Report = (stage: string, progress: number) => void
interface Gpu {
  ok: boolean
  f16: boolean
  adapter?: string
}

// Electron renderer/worker: 'wasm'. Node (e2e test): onnxruntime-node 'cpu'. Reported as 'wasm' either way.
const env = globalThis as {
  WorkerGlobalScope?: unknown
  document?: unknown
  process?: { versions?: { node?: string } }
}
const CPU = !env.WorkerGlobalScope && !env.document && env.process?.versions?.node ? 'cpu' : 'wasm'

// ---------- runtime ----------

// Static import on purpose: a dynamic import() would make the worker code-split, which Vite's default
// worker format (iife) cannot build. index.ts only imports types from here, so the main bundle stays light.
type TF = typeof transformers
transformers.env.allowLocalModels = false
transformers.env.allowRemoteModels = true
// Cache API ('transformers-cache', also caches the ORT wasm binary); Node uses its FS cache instead
transformers.env.useBrowserCache = typeof caches !== 'undefined'
// transformers.js points ORT's runtime (wasm + glue) at cdn.jsdelivr.net. When that fetch failed, every model failed
// together ("no available backend found ... Failed to fetch dynamically imported module", reproduced with the CDN
// blocked). The production bundle already ships ORT's wasm (Vite emits it from ORT's own import.meta.url
// reference), so use it and drop the third-party CDN. Dev (pre-bundled deps, no emitted wasm) keeps the CDN.
if (import.meta.env?.PROD && transformers.env.backends.onnx.wasm)
  transformers.env.backends.onnx.wasm.wasmPaths = undefined
const tf = async (): Promise<TF> => transformers

let gpuP: Promise<Gpu> | null = null
const gpu = (): Promise<Gpu> =>
  (gpuP ??= (async (): Promise<Gpu> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const a = await (navigator as any).gpu?.requestAdapter({
        powerPreference: 'high-performance'
      })
      if (a) {
        const i = a.info ?? {}
        return {
          ok: true,
          f16: a.features.has('shader-f16'),
          adapter: [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'WebGPU'
        }
      }
    } catch {
      /* no WebGPU */
    }
    return { ok: false, f16: false }
  })())

const dtypeFor = (s: ModelSpec, d: Device, g: Gpu): string | null =>
  d === 'webgpu' ? (s.dtype.webgpu && !g.f16 ? 'fp32' : s.dtype.webgpu) : s.dtype.wasm

// A failed ORT run can poison the backend for the whole JS realm (measured: after one WebGPU shader-limit error
// every later WebGPU session fails; after a WASM bad_alloc every later WASM session fails). So: stop using the
// failed device here, and tell the worker host to replace this worker once idle.
const broken = new Set<Device>()
// ORT also caches a failed runtime load for the realm, so a network failure needs a fresh worker too.
let stale = false
export const needsRecycle = (): boolean => broken.size > 0 || stale

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))
/** Download / runtime-fetch failures are identical on every device: never blame (or retry) the device for them. */
const isNetwork = (e: unknown): boolean =>
  /fetch|network|ERR_[A-Z_]+|Could not locate|status:? ?[45]\d\d|offline|timed? ?out|dynamically imported module/i.test(
    message(e)
  )

/** Short Korean reason for the UI (meta.warning). The raw error goes to the console. */
export function reasonKo(e: unknown): string {
  const m = message(e)
  if (isNetwork(e))
    return '모델 다운로드 실패 — 인터넷 연결이나 방화벽(huggingface.co)을 확인하세요'
  if (/sha-?256/i.test(m)) return '모델 파일이 손상되었습니다 — 다시 시도하세요'
  if (/no usable device/.test(m)) return '이 PC에서 실행할 수 없는 모델입니다'
  if (/bad_alloc|out of memory/i.test(m)) return '메모리 부족으로 실행하지 못했습니다'
  if (/webgpu|shader|storage buffer|device (was )?lost|GPU/i.test(m))
    return 'GPU 실행 실패 — 그래픽 드라이버를 확인하세요'
  return `실행 실패 (${m.slice(0, 48)})`
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Instance = { pipe?: any; model?: any; processor?: any }
const loaded = new Map<string, Promise<Instance>>()

function instance(s: ModelSpec, device: Device, report: Report): Promise<Instance> {
  const k = `${s.key}@${device}`
  let p = loaded.get(k)
  if (!p) {
    p = (async (): Promise<Instance> => {
      const t = await tf()
      const opts = {
        device: device === 'wasm' ? CPU : device,
        dtype: dtypeFor(s, device, await gpu()),
        progress_callback: (i: { status: string; progress?: number }) => {
          if (i.status === 'progress' && i.progress != null)
            report(`download:${s.key}`, i.progress / 100)
        }
      }
      if (s.task === 'mask-generation')
        return {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          model: await t.Sam2Model.from_pretrained(s.id, opts as any),
          processor: await t.AutoProcessor.from_pretrained(s.id)
        }
      if (s.task === 'line-drawing' || s.task === 'silhouette')
        throw new Error(`${s.key}: raw ONNX model, not a transformers.js pipeline`)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { pipe: await t.pipeline(s.task, s.id, opts as any) }
    })()
    loaded.set(k, p)
    p.catch(() => loaded.delete(k))
  }
  return p
}

function checkLicense(s: ModelSpec, o: { allowNonCommercial?: boolean }): void {
  if (!s.commercial && !o.allowNonCommercial)
    throw new Error(
      `LICENSE: ${s.id} is ${s.license} (non-commercial). Pass allowNonCommercial: true to opt in.`
    )
}

async function devicesFor(s: ModelSpec): Promise<Device[]> {
  const g = await gpu()
  const d: Device[] = []
  if (g.ok && s.dtype.webgpu && !broken.has('webgpu')) d.push('webgpu')
  if (s.dtype.wasm && !broken.has('wasm')) d.push('wasm')
  return d
}

/** Run on WebGPU, then WASM. Throws if every device fails; callers fall back to classic. */
async function withModel<T>(
  s: ModelSpec,
  report: Report,
  fn: (m: Instance) => Promise<T>
): Promise<{ value: T; device: Device }> {
  let err: unknown = new Error(
    `${s.key}: no usable device (WebGPU unavailable or failed, no WASM build)`
  )
  for (const device of await devicesFor(s)) {
    try {
      return { value: await fn(await instance(s, device, report)), device }
    } catch (e) {
      err = e
      loaded.delete(`${s.key}@${device}`)
      if (isNetwork(e)) {
        stale = true
        break
      }
      broken.add(device)
      for (const k of loaded.keys()) if (k.endsWith(`@${device}`)) loaded.delete(k)
    }
  }
  throw err
}

export async function isCached(s: ModelSpec): Promise<boolean> {
  if (s.file) {
    if ((await nativeInfo()).cached?.includes(s.key)) return true
    return typeof caches !== 'undefined' && !!(await (await caches.open(CACHE)).match(fileUrl(s)))
  }
  try {
    const t = await tf()
    const g = await gpu()
    const device = (await devicesFor(s))[0]
    if (!device) return false
    return await t.ModelRegistry.is_cached(s.id, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      device: (device === 'wasm' ? CPU : device) as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      dtype: dtypeFor(s, device, g) as any
    })
  } catch {
    return false
  }
}

// ---------- model wrappers (mask/depth at the analysed raster size) ----------

async function rawImage(img: Img): Promise<InstanceType<TF['RawImage']>> {
  const t = await tf()
  return new t.RawImage(new Uint8ClampedArray(img.data), img.width, img.height, 4).rgb()
}

type MaskResult = { mask: Mask; device: Device }

async function mlDis(img: Img, s: ModelSpec, report: Report): Promise<MaskResult> {
  const raw = await rawImage(img)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { value: out, device } = await withModel(s, report, (m): Promise<any> => m.pipe(raw))
  const ch = out.channels as number
  const a = new Uint8Array(out.width * out.height)
  for (let i = 0; i < a.length; i++) a[i] = out.data[i * ch + ch - 1] >= 128 ? 255 : 0
  return {
    mask:
      out.width === img.width && out.height === img.height
        ? a
        : resizeNearest(a, out.width, out.height, img.width, img.height),
    device
  }
}

/** full-frame relative depth (0..255, larger = nearer) for photo → 3D reconstruction */
export async function estimateDepthMap(
  img: Img,
  report: Report
): Promise<{ depth: Uint8Array; device: Device; model: string }> {
  const spec = resolveModel('depth')
  const r = await mlDepth(img, spec, report)
  return { ...r, model: spec.id }
}

async function mlDepth(
  img: Img,
  s: ModelSpec,
  report: Report
): Promise<{ depth: Uint8Array; device: Device }> {
  const raw = await rawImage(img)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { value: out, device } = await withModel(s, report, (m): Promise<any> => m.pipe(raw))
  const d = out.depth
  const data = Uint8Array.from(d.data as ArrayLike<number>)
  return {
    depth:
      d.width === img.width && d.height === img.height
        ? data
        : resizeNearest(data, d.width, d.height, img.width, img.height),
    device
  }
}

let embCache: { key: string; model: unknown; emb: Record<string, unknown> } | null = null
const imgKey = (img: Img): string => {
  let h = 0
  for (let i = 0; i < img.data.length; i += 4093) h = (h * 31 + img.data[i]) | 0
  return `${img.width}x${img.height}:${h}`
}

/**
 * SAM 2.x candidates (3 granularities) for click points, or, without points, for a 3%-inset full-frame box.
 * The caller picks: highest score for clicks, pickSubject() for the box (SAM is not a saliency model).
 */
async function mlSam(
  img: Img,
  s: ModelSpec,
  report: Report,
  points?: PromptPoint[]
): Promise<{ cands: Candidate[]; device: Device }> {
  const raw = await rawImage(img)
  const { width: w, height: h } = img
  const prompt = points?.length
    ? {
        input_points: [[points.map((p) => [p.x * w, p.y * h])]],
        input_labels: [[points.map((p) => p.label)]]
      }
    : { input_boxes: [[[w * 0.03, h * 0.03, w * 0.97, h * 0.97]]] }
  const { value, device } = await withModel(s, report, async ({ model, processor }) => {
    const inputs = await processor(raw, prompt)
    const key = imgKey(img)
    if (embCache?.key !== key || embCache.model !== model)
      embCache = { key, model, emb: await model.get_image_embeddings(inputs) }
    const out = await model({ ...inputs, ...embCache.emb })
    const masks = await processor.post_process_masks(
      out.pred_masks,
      inputs.original_sizes,
      inputs.reshaped_input_sizes
    )
    const [, n, H, W] = masks[0].dims as number[]
    const data = masks[0].data as Uint8Array
    const scores = Array.from(out.iou_scores.data as Float32Array)
    return Array.from({ length: n }, (_, k) => {
      const m = new Uint8Array(H * W)
      for (let i = 0; i < m.length; i++) m[i] = data[k * H * W + i] ? 255 : 0
      return { mask: W === w && H === h ? m : resizeNearest(m, W, H, w, h), score: scores[k] }
    })
  })
  return { cands: value, device }
}

/** Mask for the prompt (clicks) or subject (no clicks) role, whichever model family `s` is. */
async function mlMask(
  img: Img,
  s: ModelSpec,
  report: Report,
  points?: PromptPoint[]
): Promise<MaskResult & { from: string }> {
  if (s.task !== 'mask-generation') return { ...(await mlDis(img, s, report)), from: 'subject' }
  const { cands, device } = await mlSam(img, s, report, points)
  if (points?.length) {
    const n = img.width * img.height
    const ok = cands.filter((c) => {
      const f = c.mask.reduce((a, v) => a + (v ? 1 : 0), 0) / n
      return f > 0.001 && f < 0.92
    })
    const best = (ok.length ? ok : cands).reduce((a, b) => (b.score > a.score ? b : a))
    return { mask: best.mask, device, from: 'prompt' }
  }
  const pick = pickSubject(cands, segmentClassic(img), img.width, img.height, flatBackground(img))
  return { mask: pick.mask, device, from: pick.from === 'sam' ? 'subject' : 'subject→classic' }
}

// ---------- raw ONNX nets: native (main-process ONNX Runtime) first, then onnxruntime-web in this worker ----------

/** What the main process offers (src/main/cv/native.ts), reached through the worker host (index.ts). */
export interface NativeInfo {
  available: boolean
  /** e.g. 'dml#1' (DirectML adapter 1), 'coreml', 'webgpu', 'cpu' */
  backend?: string
  version?: string
  reason?: string
  /** model keys already downloaded and verified in userData */
  cached?: string[]
  /** registry models this platform must not run natively (they run in the web runtime instead) */
  unsupported?: string[]
}
export interface NativeBridge {
  info(): Promise<NativeInfo>
  ensure(key: string): Promise<void>
  run(key: string, feeds: Record<string, Feed>): Promise<Record<string, Feed>>
}
let bridge: NativeBridge | null = null
let nativeP: Promise<NativeInfo> | null = null
const nativeFailed = new Set<string>()
let activeReport: Report | null = null
export function setNativeBridge(b: NativeBridge | null): void {
  bridge = b
  nativeP = null
  nativeFailed.clear()
}
/** download progress pushed by the main process */
export const nativeProgress = (key: string, p: number): void => activeReport?.(`download:${key}`, p)
const nativeInfo = (): Promise<NativeInfo> =>
  (nativeP ??= bridge
    ? bridge.info().catch((e): NativeInfo => ({ available: false, reason: message(e) }))
    : Promise.resolve({ available: false }))

const CACHE = 'aerolume-models'
const fileUrl = (s: ModelSpec): string => `https://huggingface.co/${s.id}/resolve/main/${s.file}`

type Ort = typeof import('onnxruntime-web')
let ortP: Promise<Ort> | null = null
const ortLib = (): Promise<Ort> =>
  (ortP ??= (
    CPU === 'cpu'
      ? (import(/* @vite-ignore */ ['onnxruntime', 'node'].join('-')) as Promise<Ort>)
      : (import('onnxruntime-web/webgpu') as Promise<Ort>)
  ).then((o) => {
    // production ships this ORT's wasm next to the worker chunk; the dev server does not
    if (CPU !== 'cpu' && !import.meta.env?.PROD)
      o.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${o.env.versions.web}/dist/`
    return o
  }))

/** Download once (Cache API), verify SHA-256, report progress. */
async function modelBytes(s: ModelSpec, report: Report): Promise<Uint8Array> {
  const url = fileUrl(s)
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE) : null
  const hit = await cache?.match(url)
  if (hit) return new Uint8Array(await hit.arrayBuffer())
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`download ${s.file}: status ${r.status}`)
  const total = Number(r.headers.get('content-length')) || s.sizeMB.wasm * 1e6
  const reader = r.body.getReader()
  const parts: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.length
    report(`download:${s.key}`, Math.min(1, got / total))
  }
  const buf = new Uint8Array(got)
  let o = 0
  for (const p of parts) {
    buf.set(p, o)
    o += p.length
  }
  if (s.sha256) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
    const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
    if (hex !== s.sha256) throw new Error(`sha256 mismatch for ${s.file}`)
  }
  await cache?.put(url, new Response(buf))
  return buf
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const webSessions = new Map<string, Promise<any>>()

export interface NetResult {
  map: Float32Array
  /** 'native:dml#1', 'webgpu', 'wasm' */
  backend: string
  device: Device
}

/**
 * Run a raw-ONNX net on the best backend: native GPU (main process) -> WebGPU -> WASM. `cachedOnly` (auto mode)
 * refuses to start a download.
 */
export async function runNet(
  key: string,
  img: Img,
  report: Report,
  cachedOnly = false
): Promise<NetResult> {
  const s = resolveModel(key)
  const prep = prepareNet(s.key, img)
  activeReport = report
  const ni = await nativeInfo()
  if (
    bridge &&
    ni.available &&
    !nativeFailed.has(s.key) &&
    s.native &&
    !ni.unsupported?.includes(s.key) &&
    (!cachedOnly || ni.cached?.includes(s.key))
  ) {
    try {
      await bridge.ensure(s.key)
      const out = await bridge.run(s.key, prep.feeds)
      if (!ni.cached?.includes(s.key)) ni.cached = [...(ni.cached ?? []), s.key]
      return {
        map: prep.decode(Object.values(out)[0]),
        backend: `native:${ni.backend}`,
        device: 'webgpu'
      }
    } catch (e) {
      console.warn(`[cv] native ${s.key} failed, using the web runtime`, e)
      if (isNetwork(e)) throw e // the web runtime would download from the same place
      nativeFailed.add(s.key)
    }
  }
  if (cachedOnly && !(await isCached(s))) throw new Error(`${s.key}: not downloaded`)
  const ort = await ortLib()
  const bytes = await modelBytes(s, report)
  let err: unknown = new Error(`${s.key}: no usable device`)
  for (const device of await devicesFor(s)) {
    const k = `${s.key}@${device}`
    try {
      let sp = webSessions.get(k)
      if (!sp) {
        sp = ort.InferenceSession.create(bytes, {
          executionProviders: [device === 'wasm' ? CPU : 'webgpu']
        })
        webSessions.set(k, sp)
      }
      const session = await sp
      const feeds = Object.fromEntries(
        Object.entries(prep.feeds).map(([n, f]) => [n, new ort.Tensor('float32', f.data, f.dims)])
      )
      const out = await session.run(feeds)
      const o = out[session.outputNames[0]]
      return {
        map: prep.decode({ data: o.data as Float32Array, dims: o.dims as number[] }),
        backend: device,
        device
      }
    } catch (e) {
      err = e
      webSessions.delete(k)
      if (isNetwork(e)) {
        stale = true
        break
      }
      broken.add(device)
    }
  }
  throw err
}

// ---------- pipeline ----------

export interface Segmented {
  mask: Mask
  depth: Uint8Array | null
  /** set for line art: the strokes the drones should draw (see lines.ts lineTarget) */
  lines: Lines | null
  meta: CvMeta
}

export async function segment(img: Img, o: WorkerOpts, report: Report): Promise<Segmented> {
  const t0 = performance.now()
  const { width: w, height: h } = img
  const models: string[] = []
  const warnings: string[] = []
  const backends: string[] = []
  let device: ShapeTarget['meta']['device'] = 'classic'
  const subject = resolveModel(o.models?.subject ?? 'sam')
  const prompt = resolveModel(o.models?.prompt ?? 'sam')
  const depthSpec = resolveModel(o.models?.depth ?? 'depth')
  const positives = (o.points ?? []).filter((p) => p.label === 1)
  const usePrompt = o.pipeline === 'prompt' && positives.length > 0
  for (const s of [
    o.pipeline === 'subject' ? subject : null,
    usePrompt ? prompt : null,
    o.depth ? depthSpec : null
  ])
    if (s) checkLicense(s, o)
  const keepAt = positives.map(
    (p) => Math.min(h - 1, Math.floor(p.y * h)) * w + Math.min(w - 1, Math.floor(p.x * w))
  )
  const fail = (role: string, e: unknown, fallback: string): void => {
    console.warn(`[cv] ${role} failed`, e)
    warnings.push(`${role}: ${reasonKo(e)} ${fallback}`)
  }

  let source = 'classic'
  let mask: Mask | null = null
  let lines: Lines | null = null
  // line art: explicit, or `auto` on illustrations (flat colours + dark ink strokes)
  const illustration =
    o.pipeline === 'lineart' || o.pipeline === 'auto' ? illustrationScore(img).illustration : false
  if (o.pipeline === 'lineart' || (o.pipeline === 'auto' && illustration)) {
    // what an artist would trace: a clean character silhouette + the important interior strokes.
    // `auto` never starts a download: it uses the models only if they are already on disk.
    const cachedOnly = o.pipeline === 'auto'
    const net = async (key: string, role: string): Promise<Float32Array | null> => {
      report(key, 0)
      try {
        const r = await runNet(key, img, report, cachedOnly)
        models.push(resolveModel(key).id)
        device = r.device
        backends.push(`${key}@${r.backend}`)
        return r.map
      } catch (e) {
        if (!(cachedOnly && /not downloaded/.test(message(e))))
          fail(role, e, '(고전 방식으로 처리)')
        return null
      }
    }
    const silKey = o.models?.silhouette ?? 'animeseg'
    let alpha = await net(silKey, '실루엣 모델')
    let silSrc: string = silKey
    // the anime-silhouette net finds nothing in logos, shapes and diagrams: an empty silhouette would erase every
    // line, so treat < 0.5 % coverage as "no silhouette" and segment classically instead
    if (alpha) {
      let on = 0
      for (let i = 0; i < alpha.length; i++) if (alpha[i] > 0.5) on++
      if (on < alpha.length * 0.005) {
        warnings.push('실루엣 모델이 인물을 찾지 못했습니다 (고전 분할로 처리)')
        alpha = null
      }
    }
    if (!alpha) {
      const m = alphaMask(img) ?? segmentClassic(img, { method: o.threshold })
      alpha = Float32Array.from(m, (v) => (v ? 1 : 0))
      silSrc = 'classic'
    }
    // inked illustrations: MangaLineExtraction (artist-like structural lines); photos: Informative Drawings
    const lineKey = illustration ? 'mangaline' : 'lines'
    const map = await net(lineKey, '선화 모델')
    lines = composeOutline(img, alpha, map, o.lineDetail ?? 0.5)
    mask = lines.mask
    source = `${silSrc}+${map ? lineKey : 'ink'}`
  } else {
    const ml = async (s: ModelSpec, role: string, points?: PromptPoint[]): Promise<Mask | null> => {
      report('segment', 0)
      try {
        const r = await mlMask(img, s, report, points)
        models.push(s.id)
        device = r.device
        source = r.from
        return r.mask
      } catch (e) {
        fail(role, e, '(고전 방식으로 처리)')
        return null
      }
    }
    if (usePrompt) mask = await ml(prompt, '클릭 분할 모델', o.points)
    else if (o.pipeline !== 'classic') {
      mask = alphaMask(img)
      if (mask) source = 'alpha'
      else if (
        o.pipeline === 'subject' ||
        ((subject.commercial || o.allowNonCommercial) && (await isCached(subject)))
      )
        mask = await ml(subject, '피사체 모델')
    }
    if (mask) mask = cleanMask(mask, w, h, { radius: 1 })
    if (!mask || !mask.some((v) => v)) {
      mask = segmentClassic(img, { method: o.threshold, keepAt })
      source = 'classic'
    }
  }

  let depth: Uint8Array | null = null
  if (o.depth) {
    report('depth', 0)
    try {
      const r = await mlDepth(img, depthSpec, report)
      depth = r.depth
      models.push(depthSpec.id)
      if (device === 'classic') device = r.device
    } catch (e) {
      fail('깊이 모델', e, '(평면으로 처리)')
    }
  }
  const meta: CvMeta = {
    pipeline: `${o.pipeline}:${source}${depth ? '+depth' : ''}`,
    models,
    ms: performance.now() - t0,
    device
  }
  if (warnings.length) meta.warning = warnings.join(' · ')
  if (backends.length) meta.backend = backends.join(' ')
  return { mask, depth, lines, meta }
}

export async function capabilities(): Promise<{
  webgpu: boolean
  adapter?: string
  models: CapModel[]
}> {
  const g = await gpu()
  const models: CapModel[] = []
  for (const s of Object.values(MODELS))
    models.push({
      key: s.key,
      id: s.id,
      task: s.task,
      license: s.license,
      commercial: s.commercial,
      note: s.note,
      sizeMB: g.ok && s.dtype.webgpu ? s.sizeMB.webgpu : s.sizeMB.wasm,
      cached: await isCached(s)
    })
  return { webgpu: g.ok, adapter: g.adapter, models }
}

/** Download + initialise models (WebGPU, else WASM). Non-commercial entries need allowNonCommercial. */
export async function preload(
  keys: string[],
  report: Report,
  allowNonCommercial = false
): Promise<string[]> {
  const done: string[] = []
  for (const k of keys) {
    const s = resolveModel(k)
    checkLicense(s, { allowNonCommercial })
    if (s.file) {
      activeReport = report
      const ni = await nativeInfo()
      if (bridge && ni.available && s.native && !ni.unsupported?.includes(s.key)) await bridge.ensure(s.key)
      else await modelBytes(s, report)
    } else await withModel(s, report, async () => undefined)
    done.push(s.id)
  }
  return done
}
