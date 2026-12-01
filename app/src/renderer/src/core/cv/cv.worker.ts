// CV worker: thin dispatcher over runtime.ts (models + segmentation) and track.ts (video correspondence).
// Protocol: main posts { id, op, ... }; worker answers { id, type: 'progress' | 'done' | 'error' }.
// Ops run strictly one at a time (GPU memory is shared; also keeps the video session state simple).

import type { ShapeTarget } from '../../../../shared/types'
import { toGray, type Img } from './raster'
import {
  capabilities,
  estimateDepthMap,
  nativeProgress,
  needsRecycle,
  preload,
  segment,
  setNativeBridge,
  type NativeBridge,
  type PromptPoint,
  type Report,
  type WorkerOpts
} from './runtime'
import { lineTarget } from './lines'
import { sampleTarget } from './target'
import { buildPyramid, buildSequence, predict, type Level, type SeqFrame } from './track'

export type WorkerRequest =
  | { id: number; op: 'caps' }
  | { id: number; op: 'preload'; keys: string[]; allowNonCommercial?: boolean }
  | { id: number; op: 'image'; bitmap: ImageBitmap; maxDim: number; opts: WorkerOpts }
  | { id: number; op: 'videoBegin'; opts: WorkerOpts }
  | { id: number; op: 'videoFrame'; bitmap: ImageBitmap; t: number; maxDim: number }
  | { id: number; op: 'videoEnd' }
  | { id: number; op: 'depth'; bitmap: ImageBitmap; maxDim: number }

const ctx = self as unknown as {
  postMessage(m: unknown, t?: Transferable[]): void
  onmessage: ((e: MessageEvent<WorkerRequest | NativeMessage>) => void) | null
}

// ---------- native GPU bridge: worker -> host page (index.ts) -> preload -> main-process ONNX Runtime ----------

/** host -> worker replies for native calls, and download progress pushed by the main process */
export type NativeMessage =
  | { type: 'nativeReply'; nid: number; result?: unknown; error?: string }
  | { type: 'nativeProgress'; key: string; progress: number }
const nativeCalls = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let nid = 0
function callNative<T>(
  call: 'info' | 'ensure' | 'run',
  args: unknown[],
  transfer: Transferable[] = []
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const n = ++nid
    nativeCalls.set(n, { resolve: resolve as (v: unknown) => void, reject })
    ctx.postMessage({ type: 'native', nid: n, call, args }, transfer)
  })
}
const bridge: NativeBridge = {
  info: () => callNative('info', []),
  ensure: (key) => callNative('ensure', [key]),
  run: (key, feeds) =>
    callNative(
      'run',
      [key, feeds],
      [...new Set(Object.values(feeds).map((f) => f.data.buffer as ArrayBuffer))]
    )
}
setNativeBridge(bridge)

function toImg(bitmap: ImageBitmap, maxDim: number): Img {
  const k = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(2, Math.round(bitmap.width * k))
  const h = Math.max(2, Math.round(bitmap.height * k))
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingQuality = 'high'
  c.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return c.getImageData(0, 0, w, h)
}

// ---------- video session ----------

let video: {
  opts: WorkerOpts
  frames: SeqFrame[]
  points: PromptPoint[]
  prev: Level[] | null
  t0: number
  meta: ShapeTarget['meta'] | null
} | null = null

async function videoFrame(img: Img, t: number, report: Report): Promise<void> {
  if (!video) throw new Error('videoBegin first')
  const v = video
  const { width: w, height: h } = img
  const pyr = v.opts.pipeline === 'prompt' ? buildPyramid(toGray(img), w, h) : null
  if (pyr && v.prev && v.points.length) {
    // carry prompt points to this frame with LK, so SAM is re-prompted on the moving object
    const px = Float32Array.from(v.points.flatMap((p) => [p.x * w, p.y * h]))
    const next = predict(v.prev, pyr, px, (x, y) => [x, y])
    v.points = v.points.map((p, i) => ({
      ...p,
      x: Math.min(1, Math.max(0, next[2 * i] / w)),
      y: Math.min(1, Math.max(0, next[2 * i + 1] / h))
    }))
  }
  v.prev = pyr
  const s = await segment(img, { ...v.opts, points: v.points }, report)
  v.frames.push({ t, img, mask: s.mask, depth: s.depth, lines: s.lines })
  if (!v.meta) v.meta = { ...s.meta }
  else {
    v.meta.models = [...new Set([...v.meta.models, ...s.meta.models])]
    if (v.meta.device === 'classic') v.meta.device = s.meta.device
  }
}

// ---------- dispatch ----------

async function handle(m: WorkerRequest): Promise<{ result: unknown; transfer?: Transferable[] }> {
  const report: Report = (stage, progress) =>
    ctx.postMessage({ id: m.id, type: 'progress', progress: { stage, progress } })
  switch (m.op) {
    case 'caps':
      return { result: await capabilities() }
    case 'preload':
      return { result: await preload(m.keys, report, m.allowNonCommercial) }
    case 'image': {
      const img = toImg(m.bitmap, m.maxDim)
      const s = await segment(img, m.opts, report)
      report('sample', 0)
      const opts = { maxPoints: m.opts.maxPoints, depth: s.depth, meta: s.meta }
      const { target } = s.lines ? lineTarget(img, s.lines, opts) : sampleTarget(img, s.mask, opts)
      return { result: target, transfer: [target.mask!.buffer] }
    }
    case 'depth': {
      const img = toImg(m.bitmap, m.maxDim)
      const r = await estimateDepthMap(img, report)
      const rgb = new Uint8ClampedArray(img.data)
      return {
        result: {
          width: img.width,
          height: img.height,
          depth: r.depth,
          rgb,
          device: r.device,
          model: r.model
        },
        transfer: [r.depth.buffer, rgb.buffer]
      }
    }
    case 'videoBegin':
      video = {
        opts: m.opts,
        frames: [],
        points: m.opts.points ?? [],
        prev: null,
        t0: performance.now(),
        meta: null
      }
      return { result: true }
    case 'videoFrame':
      await videoFrame(toImg(m.bitmap, m.maxDim), m.t, report)
      return { result: video!.frames.length }
    case 'videoEnd': {
      if (!video) throw new Error('videoBegin first')
      const v = video
      video = null
      const meta = {
        ...(v.meta ?? { pipeline: v.opts.pipeline, models: [], device: 'classic' as const, ms: 0 }),
        ms: 0
      }
      const seq = buildSequence(v.frames, {
        maxPoints: v.opts.maxPoints,
        meta,
        onProgress: (p) => report('track', p)
      })
      for (const f of seq.frames) f.target.meta = { ...f.target.meta, ms: performance.now() - v.t0 }
      return { result: seq, transfer: seq.frames.map((f) => f.target.mask!.buffer) }
    }
  }
}

let chain = Promise.resolve()
ctx.onmessage = (e) => {
  const d = e.data
  // native replies must not queue behind the op that is waiting for them
  if ('type' in d) {
    if (d.type === 'nativeProgress') return nativeProgress(d.key, d.progress)
    const c = nativeCalls.get(d.nid)
    nativeCalls.delete(d.nid)
    if (d.error !== undefined) c?.reject(new Error(d.error))
    else c?.resolve(d.result)
    return
  }
  const m = d
  chain = chain.then(async () => {
    try {
      const { result, transfer } = await handle(m)
      ctx.postMessage(
        { id: m.id, type: 'done', result, recycle: needsRecycle() && !video },
        transfer ?? []
      )
    } catch (err) {
      ctx.postMessage({
        id: m.id,
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
        recycle: needsRecycle() && !video
      })
    }
  })
}
