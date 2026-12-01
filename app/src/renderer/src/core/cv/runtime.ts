// Model runtime: transformers.js / ONNX Runtime (WebGPU -> WASM; CPU when run under Node for the e2e check)
// + the segmentation pipeline with its classic fallback. Framework-free apart from transformers.js; used by
// cv.worker.ts and by tests/cv/ml.e2e.test.ts.

import * as transformers from '@huggingface/transformers'
import type { ShapeTarget } from '../../../../shared/types'
import { MODELS, resolveModel, type ModelKey, type ModelSpec } from './models'
import { alphaMask, cleanMask, flatBackground, resizeNearest, type Img, type Mask } from './raster'
import { lineArt, pickSubject, segmentClassic, type Candidate } from './target'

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
  models?: { subject?: ModelKey; depth?: ModelKey; prompt?: ModelKey }
  allowNonCommercial?: boolean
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
export const needsRecycle = (): boolean => broken.size > 0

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
      broken.add(device)
      for (const k of loaded.keys()) if (k.endsWith(`@${device}`)) loaded.delete(k)
    }
  }
  throw err
}

export async function isCached(s: ModelSpec): Promise<boolean> {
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
export async function estimateDepthMap(img: Img, report: Report): Promise<{ depth: Uint8Array; device: Device; model: string }> {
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

// ---------- pipeline ----------

export interface Segmented {
  mask: Mask
  depth: Uint8Array | null
  lines: boolean
  meta: ShapeTarget['meta']
}

export async function segment(img: Img, o: WorkerOpts, report: Report): Promise<Segmented> {
  const t0 = performance.now()
  const { width: w, height: h } = img
  const models: string[] = []
  const notes: string[] = []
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

  let source = 'classic'
  const ml = async (s: ModelSpec, points?: PromptPoint[]): Promise<Mask | null> => {
    report('segment', 0)
    try {
      const r = await mlMask(img, s, report, points)
      models.push(s.id)
      device = r.device
      source = r.from
      return r.mask
    } catch (e) {
      notes.push(`${s.key} unavailable: ${e instanceof Error ? e.message : String(e)}`)
      return null
    }
  }

  let mask: Mask | null = null
  if (usePrompt) mask = await ml(prompt, o.points)
  else if (o.pipeline !== 'classic') {
    mask = alphaMask(img)
    if (mask) source = 'alpha'
    else if (
      o.pipeline === 'subject' ||
      ((subject.commercial || o.allowNonCommercial) && (await isCached(subject)))
    ) {
      mask = await ml(subject)
    }
  }
  if (mask) mask = cleanMask(mask, w, h, { radius: 1 })
  if (!mask || !mask.some((v) => v)) {
    mask = segmentClassic(img, { method: o.threshold, keepAt })
    source = 'classic'
  }
  const lines = o.pipeline === 'lineart'
  if (lines) mask = lineArt(img, mask)

  let depth: Uint8Array | null = null
  if (o.depth) {
    report('depth', 0)
    try {
      const r = await mlDepth(img, depthSpec, report)
      depth = r.depth
      models.push(depthSpec.id)
      if (device === 'classic') device = r.device
    } catch (e) {
      notes.push(`depth unavailable: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const pipeline = `${o.pipeline}:${source}${lines ? '+lines' : ''}${depth ? '+depth' : ''}${notes.length ? ` (${notes.join('; ')})` : ''}`
  return { mask, depth, lines, meta: { pipeline, models, ms: performance.now() - t0, device } }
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
    await withModel(s, report, async () => undefined)
    done.push(s.id)
  }
  return done
}
