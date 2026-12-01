// Real-model check of the CV runtime (same code path and model ids as the worker, CPU instead of WebGPU).
// Skipped by default: downloads ~250 MB on first run (cached afterwards in transformers' FS cache).
//   PowerShell:  $env:CV_E2E=1; npx vitest run tests/cv/ml.e2e.test.ts
import { describe, expect, it } from 'vitest'
import { RawImage } from '@huggingface/transformers'
import { capabilities, segment } from '../../src/renderer/src/core/cv/runtime'
import { lineTarget } from '../../src/renderer/src/core/cv/lines'
import { segmentClassic, sampleTarget } from '../../src/renderer/src/core/cv/target'
import type { Img } from '../../src/renderer/src/core/cv/raster'

const SQUARE = 'C:/Programming_C/engine/tests/cv/fixtures/square.png'
const DOCS = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/'
const SAM = 'onnx-community/sam2.1-hiera-tiny-ONNX'
const DEPTH = 'onnx-community/depth-anything-v2-small'
const log = (...a: unknown[]): boolean => process.stderr.write(`[cv-e2e] ${a.join(' ')}\n`)
const noop = (): void => {}

async function load(src: string): Promise<Img> {
  let r = await RawImage.read(src)
  const k = Math.min(1, 1024 / Math.max(r.width, r.height))
  if (k < 1) r = await r.resize(Math.round(r.width * k), Math.round(r.height * k))
  r = r.rgba()
  return { width: r.width, height: r.height, data: new Uint8ClampedArray(r.data) }
}

function iou(a: Uint8Array, b: Uint8Array): number {
  let i = 0
  let u = 0
  for (let k = 0; k < a.length; k++) {
    if (a[k] && b[k]) i++
    if (a[k] || b[k]) u++
  }
  return u ? i / u : 0
}

const fg = (m: Uint8Array): number => m.reduce((s, v) => s + (v ? 1 : 0), 0) / m.length

describe.skipIf(!process.env.CV_E2E)('CV models (real download + inference)', () => {
  it('subject on a flat graphic: SAM box candidates are checked against classic and classic wins', async () => {
    const img = await load(SQUARE)
    const s = await segment(img, { pipeline: 'subject' }, noop)
    const q = iou(s.mask, segmentClassic(img))
    log(
      'square subject:',
      s.meta.pipeline,
      s.meta.device,
      `${s.meta.ms.toFixed(0)}ms`,
      `IoU=${q.toFixed(3)}`
    )
    expect(s.meta.models).toEqual([SAM])
    expect(s.meta.pipeline).toBe('subject:subject→classic')
    expect(q).toBeGreaterThan(0.9)
  }, 1_200_000)

  it('prompt (SAM 2.1) returns the clicked object; second click reuses the image embedding', async () => {
    const img = await load(SQUARE)
    const s = await segment(
      img,
      { pipeline: 'prompt', points: [{ x: 0.5, y: 0.5, label: 1 }] },
      noop
    )
    const q = iou(s.mask, segmentClassic(img))
    const again = await segment(
      img,
      {
        pipeline: 'prompt',
        points: [
          { x: 0.5, y: 0.5, label: 1 },
          { x: 0.02, y: 0.02, label: 0 }
        ]
      },
      noop
    )
    log(
      'square prompt:',
      s.meta.pipeline,
      `${s.meta.ms.toFixed(0)}ms`,
      `IoU=${q.toFixed(3)}`,
      `2nd click ${again.meta.ms.toFixed(0)}ms`
    )
    expect(s.meta.models).toEqual([SAM])
    expect(q).toBeGreaterThan(0.9)
    expect(again.meta.ms).toBeLessThan(500) // decoder only; the encoder alone takes >1 s on CPU
  }, 1_200_000)

  it('photo: SAM auto-box subject + Depth Anything V2 -> ShapeTarget with relief', async () => {
    const img = await load(`${DOCS}portrait-of-woman_small.jpg`)
    const s = await segment(img, { pipeline: 'subject', depth: true }, noop)
    const { target } = sampleTarget(img, s.mask, { depth: s.depth, meta: s.meta })
    const zs = target.points.map((p) => p.z)
    log(
      'photo:',
      `${img.width}x${img.height}`,
      s.meta.pipeline,
      `${s.meta.ms.toFixed(0)}ms`,
      `fg=${(fg(s.mask) * 100).toFixed(1)}%`,
      `points=${target.points.length}`,
      `contours=${target.contours.length}`,
      `z=[${Math.min(...zs).toFixed(2)},${Math.max(...zs).toFixed(2)}]`
    )
    expect(s.meta.models).toEqual([SAM, DEPTH])
    expect(s.meta.pipeline).toBe('subject:subject+depth')
    expect(fg(s.mask)).toBeGreaterThan(0.3) // head + shoulders fill about half of this portrait
    expect(fg(s.mask)).toBeLessThan(0.8)
    expect(s.depth).toHaveLength(img.width * img.height)
    expect(target.points.length).toBeGreaterThan(1000)
    expect(target.points.length).toBeLessThanOrEqual(20000)
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.5)
  }, 1_200_000)

  it('models without a CPU/WASM build fall back to classic and say why', async () => {
    const img = await load(SQUARE)
    const s = await segment(img, { pipeline: 'subject', models: { subject: 'birefnet' } }, noop)
    log('birefnet (no wasm build):', s.meta.pipeline, '|', s.meta.warning)
    expect(s.meta.device).toBe('classic')
    expect(s.meta.pipeline).toBe('subject:classic')
    expect(s.meta.warning).toBe(
      '피사체 모델: 이 PC에서 실행할 수 없는 모델입니다 (고전 방식으로 처리)'
    )
  })

  it('lineart on a photo (web runtime): anime-seg silhouette + Informative Drawings strokes, no fill', async () => {
    const img = await load(`${DOCS}portrait-of-woman_small.jpg`)
    const s = await segment(img, { pipeline: 'lineart', lineDetail: 0.5 }, noop)
    const { target } = lineTarget(img, s.lines!, { maxPoints: 5000, meta: s.meta })
    log(
      'photo lineart:',
      s.meta.pipeline,
      `${s.meta.ms.toFixed(0)}ms`,
      `polylines=${s.lines!.polylines.length}`,
      `points=${target.points.length}`
    )
    expect(s.meta.pipeline).toBe('lineart:animeseg+lines')
    expect(s.meta.models).toEqual(['skytnt/anime-seg', 'ipsilondev/informative-drawings-onnx'])
    expect(s.lines!.polylines.filter((p) => p.kind === 'outline').length).toBeGreaterThan(0)
    expect(s.meta.warning).toBeUndefined()
    expect(s.lines!.polylines.length).toBeGreaterThan(20)
    expect(target.points.length).toBeGreaterThan(1000)
    expect(target.points.every((p) => p.w >= 0.4)).toBe(true)
  }, 1_200_000)

  it('non-commercial weights are refused without the opt-in flag', async () => {
    const img = await load(SQUARE)
    await expect(
      segment(img, { pipeline: 'classic', depth: true, models: { depth: 'depth-hq-nc' } }, noop)
    ).rejects.toThrow(/LICENSE/)
  })

  it('capabilities reports the downloaded models as cached', async () => {
    const caps = await capabilities()
    log('caps:', JSON.stringify(caps.models.map((m) => [m.key, m.sizeMB, m.cached])))
    expect(caps.webgpu).toBe(false)
    expect(caps.models.find((m) => m.key === 'sam')?.cached).toBe(true)
    expect(caps.models.find((m) => m.key === 'depth')?.cached).toBe(true)
  }, 120_000)
})
