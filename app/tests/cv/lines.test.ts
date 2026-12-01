import { describe, expect, it } from 'vitest'
import {
  composeOutline,
  extractLines,
  illustrationScore,
  lineTarget,
  marchingSquares,
  resample,
  smoothClosed,
  tracePolylines,
  zhangSuen
} from '../../src/renderer/src/core/cv/lines'
import { prepareNet } from '../../src/renderer/src/core/cv/nets'
import type { Img } from '../../src/renderer/src/core/cv/raster'
import { maskBox } from '../../src/renderer/src/core/cv/target'
import { canvas, fillRect, texture } from './synth'

const meta = { pipeline: 'test', models: [], ms: 0, device: 'classic' as const }
type C = [number, number, number, number]
const INK: C = [25, 25, 30, 255]

/** Thick polyline/disc painter for synthetic "drawings". */
function stroke(img: Img, pts: Array<[number, number]>, width: number, c: C): void {
  const r = width / 2
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, ay] = pts[k]
    const [bx, by] = pts[k + 1]
    const len = Math.hypot(bx - ax, by - ay)
    for (let t = 0; t <= len; t += 0.25) {
      const x = ax + ((bx - ax) * t) / len
      const y = ay + ((by - ay) * t) / len
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++)
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++)
          if (dx * dx + dy * dy <= r * r) {
            const xx = Math.round(x + dx)
            const yy = Math.round(y + dy)
            if (xx >= 0 && yy >= 0 && xx < img.width && yy < img.height)
              img.data.set(c, (yy * img.width + xx) * 4)
          }
    }
  }
}
const circle = (cx: number, cy: number, r: number): Array<[number, number]> =>
  Array.from({ length: 73 }, (_, i) => [
    cx + r * Math.cos((i / 72) * 2 * Math.PI),
    cy + r * Math.sin((i / 72) * 2 * Math.PI)
  ])

/** Light-grey sheet: a flat-coloured "face" with an inked outline, eyes, a Y-shaped junction and an open line. */
function drawing(): { img: Img; ink: Uint8Array } {
  const img = canvas(320, 240, [228, 228, 232, 255])
  // flat skin fill, then ink on top (like cel art)
  for (let y = 0; y < 240; y++)
    for (let x = 0; x < 320; x++)
      if ((x - 110) ** 2 + (y - 120) ** 2 < 70 ** 2)
        img.data.set([248, 214, 170, 255], (y * 320 + x) * 4)
  stroke(img, circle(110, 120, 70), 3, INK) // closed outline
  stroke(img, circle(85, 105, 9), 3, INK) // eye (closed)
  stroke(img, circle(135, 105, 9), 3, INK)
  stroke(
    img,
    [
      [90, 150],
      [110, 160],
      [130, 150]
    ],
    3,
    INK
  ) // mouth (open)
  stroke(
    img,
    [
      [230, 40],
      [230, 110]
    ],
    3,
    INK
  ) // Y stem
  stroke(
    img,
    [
      [230, 110],
      [200, 170]
    ],
    3,
    INK
  ) // Y left
  stroke(
    img,
    [
      [230, 110],
      [260, 170]
    ],
    3,
    INK
  ) // Y right
  stroke(
    img,
    [
      [200, 205],
      [300, 205]
    ],
    3,
    INK
  ) // open horizontal line
  const ink = new Uint8Array(320 * 240)
  for (let i = 0; i < ink.length; i++) if (img.data[i * 4] < 60) ink[i] = 255
  return { img, ink }
}

function distToInk(ink: Uint8Array, w: number, x: number, y: number): number {
  let best = Infinity
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      const xx = Math.round(x) + dx
      const yy = Math.round(y) + dy
      if (ink[yy * w + xx]) best = Math.min(best, Math.hypot(dx, dy))
    }
  return best
}

describe('line extraction (classical)', () => {
  it('Zhang-Suen thins a 7 px bar to a 1 px centre line', () => {
    const m = new Uint8Array(60 * 20)
    for (let y = 7; y < 14; y++) for (let x = 5; x < 55; x++) m[y * 60 + x] = 255
    const s = zhangSuen(m, 60, 20)
    for (let x = 10; x < 50; x++) {
      const col = [...Array(20).keys()].filter((y) => s[y * 60 + x])
      expect(col).toHaveLength(1)
      expect(Math.abs(col[0] - 10)).toBeLessThanOrEqual(1)
    }
  })

  it('traces an open line, a closed loop and a 3-way junction as separate polylines', () => {
    const w = 80
    const h = 80
    const s = new Uint8Array(w * h)
    for (let x = 5; x < 40; x++) s[5 * w + x] = 255 // open line
    for (const [x, y] of circle(55, 25, 12)) s[Math.round(y) * w + Math.round(x)] = 255 // loop
    const sk = zhangSuen(s, w, h) // make the rasterised circle 8-thin
    for (let y = 40; y < 60; y++) sk[y * w + 40] = 255 // Y stem
    for (let k = 1; k < 15; k++) {
      sk[(60 + k) * w + 40 - k] = 255
      sk[(60 + k) * w + 40 + k] = 255
    }
    const pl = tracePolylines(sk, w, h)
    const open = pl.filter((p) => !p.closed)
    const closed = pl.filter((p) => p.closed)
    expect(closed).toHaveLength(1)
    expect(open.length).toBeGreaterThanOrEqual(4) // line + 3 Y branches
    const line = open.find((p) => p.pts.every(([, y]) => y === 5))!
    expect(line.pts[0][0]).toBe(5)
    expect(line.pts[line.pts.length - 1][0]).toBe(39)
  })

  it('resamples a polyline at uniform arc length', () => {
    const pts = resample(
      [
        [0, 0],
        [10, 0],
        [10, 10]
      ],
      2.5,
      false
    )
    for (let i = 1; i < pts.length - 1; i++)
      expect(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])).toBeLessThanOrEqual(
        2.5 + 1e-9
      )
    expect(pts[pts.length - 1]).toEqual([10, 10])
  })

  it('drawing -> stroke points only: on the ink, no fill, open/closed polylines, region colours', () => {
    const { img, ink } = drawing()
    const lines = extractLines(img, 0.5)
    const { target, px } = lineTarget(img, lines, { maxPoints: 4000, meta })
    expect(target.points.length).toBeGreaterThan(300)
    expect(target.points.length).toBeLessThanOrEqual(4000)
    // every sample sits on a drawn stroke (skeleton = stroke centre)
    for (let i = 0; i < px.length / 2; i++)
      expect(distToInk(ink, 320, px[2 * i], px[2 * i + 1])).toBeLessThanOrEqual(1.5)
    // nothing inside the flat skin fill away from the strokes (no fill points in line-art mode)
    const insideFill = target.points.filter((_, i) => {
      const x = px[2 * i]
      const y = px[2 * i + 1]
      return (x - 110) ** 2 + (y - 128) ** 2 < 14 ** 2 // cheek area between eyes and mouth
    })
    expect(insideFill).toHaveLength(0)
    // contours carry the strokes: closed outline/eyes repeat their first point, the open lines do not
    const closed = target.contours.filter(
      (c) => c.length > 3 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1]
    )
    const open = target.contours.filter(
      (c) => !(c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1])
    )
    expect(closed.length).toBeGreaterThanOrEqual(3)
    expect(open.length).toBeGreaterThanOrEqual(4)
    // weights from stroke strength, colours from the bounded region (never the black ink)
    for (const p of target.points) {
      expect(p.w).toBeGreaterThanOrEqual(0.4)
      expect(p.w).toBeLessThanOrEqual(1)
      expect(Math.max(...p.color)).toBeGreaterThan(0.6)
      expect(Math.abs(p.x)).toBeLessThanOrEqual(0.5 + 1e-9)
      expect(Math.abs(p.y)).toBeLessThanOrEqual(0.5 + 1e-9)
    }
    expect(target.mask).toBe(lines.mask)
  })

  it('outlines dark fills (ink merged into a dark region) without filling them', () => {
    const img = canvas(200, 160, [228, 228, 232, 255])
    fillRect(img, 50, 40, 150, 120, [30, 34, 60, 255]) // navy "dress"
    stroke(
      img,
      [
        [20, 140],
        [180, 140]
      ],
      3,
      INK
    ) // plus one real ink line elsewhere
    const lines = extractLines(img, 0.5)
    const { px } = lineTarget(img, lines, { maxPoints: 3000, meta })
    let onEdge = 0
    for (let i = 0; i < px.length / 2; i++) {
      const x = px[2 * i]
      const y = px[2 * i + 1]
      const inside = x > 56 && x < 144 && y > 46 && y < 114
      expect(inside).toBe(false)
      if (Math.min(Math.abs(x - 50), Math.abs(x - 149), Math.abs(y - 40), Math.abs(y - 119)) < 3)
        onEdge++
    }
    expect(onEdge).toBeGreaterThan(50)
  })

  it('detail slider: higher detail keeps faint strokes, lower drops them', () => {
    const { img } = drawing()
    stroke(
      img,
      [
        [20, 20],
        [60, 30]
      ],
      2,
      [170, 170, 175, 255]
    ) // faint pencil-ish stroke
    const faint = (d: number): number => {
      const { px } = lineTarget(img, extractLines(img, d), { maxPoints: 20000, meta })
      let n = 0
      for (let i = 0; i < px.length / 2; i++)
        if (px[2 * i] < 62 && px[2 * i + 1] < 34 && px[2 * i + 1] > 16) n++
      return n
    }
    expect(faint(0)).toBe(0)
    expect(faint(1)).toBeGreaterThan(10)
    const n0 = extractLines(img, 0).polylines.length
    const n1 = extractLines(img, 1).polylines.length
    expect(n1).toBeGreaterThanOrEqual(n0)
  })

  it('illustration detector: drawing yes, textured photo-like image no, flat logo without ink no', () => {
    expect(illustrationScore(drawing().img).illustration).toBe(true)
    expect(illustrationScore(texture(200, 150)).illustration).toBe(false)
    const logo = fillRect(canvas(200, 150), 40, 30, 160, 120, [220, 40, 40, 255])
    expect(illustrationScore(logo).illustration).toBe(false)
  })

  it('flat logo without ink still yields its colour boundaries as lines', () => {
    const logo = fillRect(canvas(200, 150), 40, 30, 160, 120, [220, 40, 40, 255])
    const lines = extractLines(logo, 0.5)
    const { target } = lineTarget(logo, lines, { maxPoints: 2000, meta })
    expect(target.points.length).toBeGreaterThan(100)
    expect(maskBox(lines.skeleton, 200, 150)!.size).toBeGreaterThan(110)
  })

  it('depth becomes z on stroke points', () => {
    const { img } = drawing()
    const depth = new Float32Array(320 * 240).map((_, i) => i % 320)
    const { target } = lineTarget(img, extractLines(img, 0.5), { maxPoints: 3000, depth, meta })
    const zs = target.points.map((p) => p.z)
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.8)
  })
})

describe('silhouette outline + interior strokes', () => {
  it('marching squares: sub-pixel loop on a soft disc, holes become separate loops', () => {
    const w = 80
    const h = 80
    const f = new Float32Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 40, y - 40)
        f[y * w + x] = Math.min(1, Math.max(0, 25.5 - d)) // soft edge: iso 0.5 at r = 25
        if (Math.hypot(x - 40, y - 40) < 8) f[y * w + x] = 0 // a hole
      }
    const loops = marchingSquares(f, w, h, 0.5)
    expect(loops).toHaveLength(2)
    const outer = loops.reduce((a, b) => (b.length > a.length ? b : a))
    for (const [x, y] of outer) expect(Math.abs(Math.hypot(x - 40, y - 40) - 25)).toBeLessThan(0.15)
    const smooth = smoothClosed(outer, 1.2)
    for (const [x, y] of smooth) expect(Math.abs(Math.hypot(x - 40, y - 40) - 25)).toBeLessThan(0.3)
  })

  it('composeOutline: one closed silhouette loop + interior strokes that never duplicate it', () => {
    const { img } = drawing()
    // silhouette = the face disc (r 70) with a soft edge
    const alpha = new Float32Array(320 * 240)
    for (let y = 0; y < 240; y++)
      for (let x = 0; x < 320; x++)
        alpha[y * 320 + x] = Math.min(1, Math.max(0, 71.5 - Math.hypot(x - 110, y - 120)))
    const lines = composeOutline(img, alpha, null, 0.5)
    const outline = lines.polylines.filter((p) => p.kind === 'outline')
    const inner = lines.polylines.filter((p) => p.kind === 'inner')
    expect(outline).toHaveLength(1)
    expect(outline[0].closed).toBe(true)
    for (const [x, y] of outline[0].pts)
      expect(Math.abs(Math.hypot(x - 110, y - 120) - 71)).toBeLessThan(1)
    // eyes + mouth are inside; the Y and the horizontal line are outside the silhouette and dropped
    expect(inner.length).toBeGreaterThanOrEqual(3)
    for (const p of inner)
      for (const [x, y] of p.pts) {
        const r = Math.hypot(x - 110, y - 120)
        expect(r).toBeLessThan(71 - 3) // kept away from the outline (no double stroke)
      }
    const { target } = lineTarget(img, lines, { maxPoints: 3000, meta })
    expect(target.points.filter((p) => p.w === 1).length).toBeGreaterThan(100) // outline points first, w = 1
    expect(target.points[0].w).toBe(1)
    expect(target.contours[0][0]).toEqual(target.contours[0][target.contours[0].length - 1])
  })

  it('net pre/post-processing round-trips to the image size', () => {
    const img = fillRect(canvas(300, 200), 100, 50, 200, 150, [20, 20, 20, 255])
    for (const key of ['animeseg', 'toonout', 'mangaline', 'lines']) {
      const prep = prepareNet(key, img)
      const [feed] = Object.values(prep.feeds)
      const n = feed.dims.reduce((a, b) => a * b, 1)
      expect(feed.data.length).toBe(n)
      // fake an output of the model's spatial size: 1 inside the letterboxed/stretched/padded image area
      const H = feed.dims[2]
      const W = feed.dims[3]
      const out = {
        data: new Float32Array(H * W).fill(key === 'mangaline' ? 255 : 1),
        dims: [1, 1, H, W]
      }
      const map = prep.decode(out)
      expect(map).toHaveLength(300 * 200)
      expect(Math.min(...map)).toBeGreaterThan(0.99)
    }
    // animeseg letterbox: the image occupies the centre rows of the 1024 square, black padding around
    const a = prepareNet('animeseg', img).feeds.img
    expect(a.dims).toEqual([1, 3, 1024, 1024])
    expect(a.data[0]).toBe(0)
    expect(a.data[512 * 1024 + 10]).toBeGreaterThan(0.9) // white canvas pixel inside the letterbox
  })
})
