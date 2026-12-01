// CV core public API (renderer main thread). Heavy work runs in cv.worker.ts; text/SVG and the pure helpers
// run anywhere. Device order inside the worker: WebGPU -> WASM -> classic (no model, always available offline).
//
// Pipelines: 'classic' (no model) | 'subject' (SAM 2.1 auto box prompt; flat-background graphics defer to classic)
// | 'prompt' (SAM 2.1 clicks) | 'lineart' (the drawing's strokes as polylines: inked illustrations traced exactly
// without a model, photos via the Informative Drawings line model) | 'auto' (illustration -> lineart, transparent
// -> alpha, else subject if its model is already cached, else classic; never triggers a download).
// meta.pipeline = "<requested>:<what ran>[+depth]", e.g. "auto:ink", "subject:subject+depth", "subject:classic".
// meta.warning (CvMeta) = short Korean reason when a model could not be used; absent when everything ran.
// Line art: points only on strokes (w = 0.4..1 by stroke strength, colour of the region the stroke bounds);
// contours = stroke polylines (open; closed loops repeat their first point); mask = stroke mask.
//
// Output conventions (ShapeTarget, src/shared/types.ts):
// - width/height/mask/contours are in the *analysed raster* (source downscaled to <= 1024 px, 512 px for video).
// - contours: each outer border (positive shoelace area in px, y down) followed by its holes (negative area).
// - points: x,y normalised by the mask bounding box (max side = 1, centred, y up); video uses the union box of all
//   frames so motion is preserved. w = 1 on outlines, 0.15..1 inside (Sobel detail), z from depth when requested.

import type { ShapeSequence, ShapeTarget } from '../../../../shared/types'
import { MODELS, resolveModel, type ModelKey } from './models'
import { sampleTarget, segmentClassic } from './target'
import type { WorkerRequest } from './cv.worker'
import type { CapModel, CvMeta, Pipeline, PromptPoint, WorkerOpts } from './runtime'

export type { CvMeta, Pipeline, PromptPoint, ModelKey }
export { MODELS }

export interface Progress {
  stage: string
  progress: number
}

export interface AnalyzeOptions {
  pipeline: Pipeline
  /** prompt pipeline: clicks in 0..1 image coordinates (y down). Classic fallback keeps the clicked parts. */
  points?: PromptPoint[]
  depth?: boolean
  /** default 20000 for images, 5000 for video */
  maxPoints?: number
  threshold?: 'otsu' | 'adaptive'
  /** override registry entries, e.g. { depth: 'depth-hq-nc' } (needs allowNonCommercial) */
  models?: WorkerOpts['models']
  allowNonCommercial?: boolean
  /** 'lineart' (and 'auto' on illustrations): 0 = only bold, long strokes .. 1 = every faint stroke. Default 0.5 */
  lineDetail?: number
  onProgress?: (p: Progress) => void
  signal?: AbortSignal
}

export interface VideoOptions extends AnalyzeOptions {
  /** sampling rate, default 10 */
  fps?: number
  /** default 60; long clips are sampled evenly across the whole duration */
  maxFrames?: number
}

export interface CvCapabilities {
  webgpu: boolean
  adapter?: string
  models: CapModel[]
}

const IMAGE_MAX = 1024
const VIDEO_MAX = 512

// ---------- worker client ----------

type Pending = {
  resolve: (v: unknown) => void
  reject: (e: unknown) => void
  onProgress?: (p: Progress) => void
}
let worker: Worker | null = null
let seq = 0
const pending = new Map<number, Pending>()

function failAll(err: unknown): void {
  for (const p of pending.values()) p.reject(err)
  pending.clear()
}

function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./cv.worker.ts', import.meta.url), { type: 'module' })
  let retire = false
  const unsubscribe = native?.onProgress((key, progress) =>
    w.postMessage({ type: 'nativeProgress', key, progress })
  )
  w.addEventListener('error', () => unsubscribe?.())
  w.onmessage = (e: MessageEvent): void => {
    const m = e.data
    if (m.type === 'native') return relayNative(w, m)
    const p = pending.get(m.id)
    if (!p) return
    if (m.type === 'progress') return p.onProgress?.(m.progress)
    pending.delete(m.id)
    if (m.type === 'done') p.resolve(m.result)
    else p.reject(new Error(m.error))
    // a failed ORT run poisons that backend for the worker's lifetime: replace the worker once idle
    retire ||= !!m.recycle
    if (retire && pending.size === 0) {
      w.terminate()
      if (worker === w) worker = null
    }
  }
  w.onerror = (e): void => {
    failAll(new Error(`CV worker crashed: ${e.message}`))
    w.terminate()
    if (worker === w) worker = null
  }
  return (worker = w)
}

// ---------- native GPU relay (desktop app only; the web demo's shim reports it unavailable) ----------

type NativeApi = {
  info(): Promise<unknown>
  ensure(key: string): Promise<void>
  run(key: string, feeds: unknown): Promise<Record<string, { data: Float32Array; dims: number[] }>>
  onProgress(cb: (key: string, progress: number) => void): () => void
}
const native: NativeApi | undefined = (globalThis as { api?: { cvNative?: NativeApi } }).api
  ?.cvNative

function relayNative(
  w: Worker,
  m: { nid: number; call: 'info' | 'ensure' | 'run'; args: unknown[] }
): void {
  const reply = (r: { result?: unknown; error?: string }, transfer: Transferable[] = []): void =>
    w.postMessage({ type: 'nativeReply', nid: m.nid, ...r }, transfer)
  if (!native) return reply({ result: { available: false, reason: 'no native bridge' } })
  const fn = native[m.call] as (...a: unknown[]) => Promise<unknown>
  fn(...m.args).then(
    (result) => {
      const buffers =
        m.call === 'run'
          ? Object.values(result as Record<string, { data: Float32Array }>).map(
              (f) => f.data.buffer as ArrayBuffer
            )
          : []
      reply({ result }, buffers)
    },
    (e) => reply({ error: e instanceof Error ? e.message : String(e) })
  )
}

const abortError = (): DOMException => new DOMException('CV analysis aborted', 'AbortError')

/** Abort = terminate the worker (ONNX runs are not interruptible); models reload from the browser cache next time. */
type Request = WorkerRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never

function call<T>(
  msg: Request,
  transfer: Transferable[],
  onProgress?: (p: Progress) => void,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress })
    signal?.addEventListener(
      'abort',
      () => {
        if (!pending.has(id)) return
        worker?.terminate()
        worker = null
        failAll(abortError())
      },
      { once: true }
    )
    getWorker().postMessage({ ...msg, id }, transfer)
  })
}

function workerOpts(o: AnalyzeOptions): WorkerOpts {
  const { pipeline, points, depth, maxPoints, threshold, models, allowNonCommercial, lineDetail } =
    o
  return { pipeline, points, depth, maxPoints, threshold, models, allowNonCommercial, lineDetail }
}

// ---------- public API ----------

export function cvCapabilities(): Promise<CvCapabilities> {
  return call<CvCapabilities>({ op: 'caps' }, [])
}

/** Download + compile models ahead of time (onboarding screen). Accepts registry keys or HF ids. */
export function preloadModels(
  ids: string[],
  onProgress?: (p: Progress) => void,
  opts: { allowNonCommercial?: boolean; signal?: AbortSignal } = {}
): Promise<string[]> {
  ids.forEach(resolveModel) // throw early on typos
  return call<string[]>(
    { op: 'preload', keys: ids, allowNonCommercial: opts.allowNonCommercial },
    [],
    onProgress,
    opts.signal
  )
}

export async function analyzeImage(
  source: ImageBitmap | Blob | HTMLImageElement | ImageData,
  opts: AnalyzeOptions
): Promise<ShapeTarget> {
  opts.onProgress?.({ stage: 'decode', progress: 0 })
  const bitmap = await createImageBitmap(source) // copy: the caller keeps its own bitmap
  return call<ShapeTarget>(
    { op: 'image', bitmap, maxDim: IMAGE_MAX, opts: workerOpts(opts) },
    [bitmap],
    opts.onProgress,
    opts.signal
  )
}

export interface DepthMap {
  width: number
  height: number
  /** relative depth 0..255, larger = nearer (Depth Anything V2 disparity-like output) */
  depth: Uint8Array
  /** RGBA pixels of the analysed image */
  rgb: Uint8ClampedArray
  device: string
  model: string
}

/** Full-frame monocular depth of a photo (photo → 3D venue reconstruction). Needs the depth model (downloaded once). */
export async function estimateDepth(
  source: ImageBitmap | Blob | HTMLImageElement | ImageData,
  opts: { onProgress?: (p: Progress) => void; signal?: AbortSignal; maxDim?: number } = {}
): Promise<DepthMap> {
  opts.onProgress?.({ stage: 'decode', progress: 0 })
  const bitmap = await createImageBitmap(source)
  return call<DepthMap>(
    { op: 'depth', bitmap, maxDim: opts.maxDim ?? 768 },
    [bitmap],
    opts.onProgress,
    opts.signal
  )
}

export async function analyzeVideo(file: Blob, opts: VideoOptions): Promise<ShapeSequence> {
  const o = { ...opts, maxPoints: opts.maxPoints ?? 5000 }
  const fps = o.fps ?? 10
  const maxFrames = o.maxFrames ?? 60
  await call({ op: 'videoBegin', opts: workerOpts(o) }, [], undefined, o.signal)
  const url = URL.createObjectURL(file)
  try {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.src = url
    await once(v, 'loadedmetadata', o.signal)
    const duration = Number.isFinite(v.duration) ? v.duration : maxFrames / fps
    const natural = Math.floor(duration * fps) + 1
    const n = Math.max(1, Math.min(maxFrames, natural))
    const step = n < 2 ? 0 : natural <= maxFrames ? 1 / fps : duration / (n - 1)
    const k = Math.min(1, VIDEO_MAX / Math.max(v.videoWidth, v.videoHeight))
    for (let i = 0; i < n; i++) {
      const t = Math.min(duration, i * step)
      v.currentTime = t
      await once(v, 'seeked', o.signal)
      const bitmap = await createImageBitmap(v, {
        resizeWidth: Math.round(v.videoWidth * k),
        resizeHeight: Math.round(v.videoHeight * k),
        resizeQuality: 'high'
      })
      const sub = (p: Progress): void =>
        o.onProgress?.({ stage: `frame ${i + 1}/${n} ${p.stage}`, progress: (i + p.progress) / n })
      await call({ op: 'videoFrame', bitmap, t, maxDim: VIDEO_MAX }, [bitmap], sub, o.signal)
      o.onProgress?.({ stage: 'frames', progress: (i + 1) / n })
    }
  } finally {
    URL.revokeObjectURL(url)
  }
  return call<ShapeSequence>({ op: 'videoEnd' }, [], o.onProgress, o.signal)
}

function once(el: HTMLMediaElement, ev: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = (): void => (cleanup(), resolve())
    const fail = (): void => (
      cleanup(),
      reject(
        signal?.aborted
          ? abortError()
          : new Error(`Video decode failed (${el.error?.message ?? 'unsupported codec'})`)
      )
    )
    const cleanup = (): void => {
      el.removeEventListener(ev, ok)
      el.removeEventListener('error', fail)
      signal?.removeEventListener('abort', fail)
    }
    el.addEventListener(ev, ok, { once: true })
    el.addEventListener('error', fail, { once: true })
    signal?.addEventListener('abort', fail, { once: true })
  })
}

/** Text -> ShapeTarget, synchronous, model-free (alpha silhouette of the rendered glyphs). Supports '\n'. */
export function textToTarget(
  text: string,
  font = '700 160px "Pretendard", "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
  maxPoints = 20000
): ShapeTarget {
  const t0 = performance.now()
  const lines = text.split('\n')
  const measure = new OffscreenCanvas(1, 1).getContext('2d')!
  measure.font = font
  const metrics = lines.map((l) => measure.measureText(l || ' '))
  const lineH = Math.ceil(
    Math.max(...metrics.map((m) => m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) * 1.1
  )
  const pad = Math.ceil(lineH * 0.1)
  let w = Math.ceil(Math.max(...metrics.map((m) => m.width))) + 2 * pad
  let h = lineH * lines.length + 2 * pad
  const k = Math.min(1, IMAGE_MAX / Math.max(w, h))
  w = Math.max(2, Math.round(w * k))
  h = Math.max(2, Math.round(h * k))
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  c.scale(k, k)
  c.font = font
  c.fillStyle = '#fff'
  c.textBaseline = 'top'
  lines.forEach((l, i) => c.fillText(l, pad, pad + i * lineH))
  const img = c.getImageData(0, 0, w, h)
  const mask = segmentClassic(img)
  return sampleTarget(img, mask, {
    maxPoints,
    meta: { pipeline: 'text', models: [], ms: performance.now() - t0, device: 'classic' }
  }).target
}

/** SVG markup -> ShapeTarget via rasterisation (alpha silhouette, fills keep their colours). */
export async function svgToTarget(svgText: string, maxPoints = 20000): Promise<ShapeTarget> {
  const t0 = performance.now()
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
  try {
    const im = new Image()
    im.src = url
    await im.decode()
    const k = IMAGE_MAX / Math.max(im.naturalWidth || IMAGE_MAX, im.naturalHeight || IMAGE_MAX)
    const w = Math.max(2, Math.round((im.naturalWidth || IMAGE_MAX) * k))
    const h = Math.max(2, Math.round((im.naturalHeight || IMAGE_MAX) * k))
    const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
    c.drawImage(im, 0, 0, w, h)
    const img = c.getImageData(0, 0, w, h)
    return sampleTarget(img, segmentClassic(img), {
      maxPoints,
      meta: { pipeline: 'svg', models: [], ms: performance.now() - t0, device: 'classic' }
    }).target
  } finally {
    URL.revokeObjectURL(url)
  }
}
