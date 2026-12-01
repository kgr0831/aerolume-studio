// Native GPU path (main-process ONNX Runtime: DirectML on Windows) driven directly in Node, through the same
// NativeBridge interface the CV worker uses. Skipped by default; downloads ~270 MB into a temp model folder once.
//   PowerShell:  $env:CV_E2E=1; npx vitest run tests/cv/native.e2e.test.ts
//   CV_VIS=<dir> also writes input | silhouette | lines | points PNGs for the images in CV_IMAGES (comma-separated)
import { describe, expect, it } from 'vitest'
import { tmpdir } from 'os'
import { join } from 'path'
import sharp from 'sharp'
import { createNativeCv } from '../../src/main/cv/native'
import { lineTarget } from '../../src/renderer/src/core/cv/lines'
import type { Img } from '../../src/renderer/src/core/cv/raster'
import { segment, setNativeBridge } from '../../src/renderer/src/core/cv/runtime'

const modelDir = process.env.CV_MODEL_DIR ?? join(tmpdir(), 'aerolume-cv-models')
const log = (...a: unknown[]): boolean => process.stderr.write(`[native-e2e] ${a.join(' ')}\n`)
const noop = (): void => {}

async function load(src: string | Buffer): Promise<Img> {
  const { data, info } = await sharp(src)
    .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) }
}

/** input | silhouette | lines (polylines) | final points — one PNG per image */
async function sideBySide(
  img: Img,
  s: Awaited<ReturnType<typeof segment>>,
  file: string
): Promise<void> {
  const { width: w, height: h } = img
  const { target, px } = lineTarget(img, s.lines!, { maxPoints: 6000, meta: s.meta })
  const panel = (): Buffer => Buffer.alloc(w * h * 3, 10)
  const sil = panel()
  for (let i = 0; i < w * h; i++) if (s.mask[i]) sil.set([70, 90, 150], i * 3)
  const strokes = panel()
  const put = (b: Buffer, x: number, y: number, c: number[], r = 0): void => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const xx = Math.round(x) + dx
        const yy = Math.round(y) + dy
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) b.set(c, (yy * w + xx) * 3)
      }
  }
  for (const pl of s.lines!.polylines)
    for (const [x, y] of pl.pts)
      put(strokes, x, y, pl.kind === 'outline' ? [255, 210, 80] : [230, 230, 240])
  const pts = panel()
  target.points.forEach((p, i) =>
    put(
      pts,
      px[2 * i],
      px[2 * i + 1],
      p.color.map((v) => Math.round(v * 255)),
      1
    )
  )
  const input = await sharp(Buffer.from(img.data), { raw: { width: w, height: h, channels: 4 } })
    .flatten({ background: '#fff' })
    .png()
    .toBuffer()
  const png = (b: Buffer): Promise<Buffer> =>
    sharp(b, { raw: { width: w, height: h, channels: 3 } })
      .png()
      .toBuffer()
  await sharp({ create: { width: w * 4 + 30, height: h, channels: 3, background: '#000' } })
    .composite([
      { input, left: 0, top: 0 },
      { input: await png(sil), left: w + 10, top: 0 },
      { input: await png(strokes), left: 2 * w + 20, top: 0 },
      { input: await png(pts), left: 3 * w + 30, top: 0 }
    ])
    .png()
    .toFile(file)
}

describe.skipIf(!process.env.CV_E2E)('native GPU CV (onnxruntime-node)', () => {
  const cv = createNativeCv({ modelDir, log: (...a) => log(...a.map(String)) })

  it('exposes DirectML/WebGPU and verifies downloaded models by SHA-256', async () => {
    for (const k of ['animeseg', 'mangaline', 'lines']) {
      await cv.ensure(k)
      expect(await cv.verify(k)).toBe(true)
    }
    const info = await cv.info()
    log('info', JSON.stringify(info))
    expect(info.available).toBe(true)
    expect(info.cached).toEqual(expect.arrayContaining(['animeseg', 'mangaline', 'lines']))
  }, 1_800_000)

  it('line art through the native bridge: silhouette + interior strokes, timings per image', async () => {
    setNativeBridge({
      info: () => cv.info(),
      ensure: (k) => cv.ensure(k),
      run: (k, f) => cv.run(k, f)
    })
    const images = (process.env.CV_IMAGES ?? '').split(',').filter(Boolean)
    const fallback =
      'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/portrait-of-woman_small.jpg'
    for (const src of images.length ? images : [fallback]) {
      const img = await load(
        src.startsWith('http') ? Buffer.from(await (await fetch(src)).arrayBuffer()) : src
      )
      await segment(img, { pipeline: 'lineart' }, noop) // warm-up (sessions, shader compile)
      const s = await segment(img, { pipeline: 'lineart', lineDetail: 0.5 }, noop)
      const outlines = s.lines!.polylines.filter((p) => p.kind === 'outline').length
      const inner = s.lines!.polylines.length - outlines
      log(
        src.split(/[\\/]/).pop(),
        `${img.width}x${img.height}`,
        s.meta.pipeline,
        s.meta.backend,
        `${s.meta.ms.toFixed(0)}ms`,
        `outline loops=${outlines}`,
        `inner strokes=${inner}`
      )
      expect(s.meta.backend).toMatch(/native:/)
      expect(s.meta.warning).toBeUndefined()
      expect(outlines).toBeGreaterThan(0)
      if (process.env.CV_VIS)
        await sideBySide(
          img,
          s,
          join(
            process.env.CV_VIS,
            `outline_${src
              .split(/[\\/]/)
              .pop()!
              .replace(/\.\w+$/, '')}.png`
          )
        )
    }
    setNativeBridge(null)
  }, 1_800_000)
})
