// Line extraction ("선 따기") for line-art shows: the drones draw the drawing's strokes, not its silhouette.
// ink map (black top-hat: dark structures thinner than the structuring element, i.e. inked lines, not the edges of
// big dark regions) or a learned line map -> hysteresis -> Zhang-Suen skeleton -> spur pruning -> polylines
// (crossing-number graph tracing) -> uniform arc-length samples. Pure TS (Node-testable).

import type { RGB, ShapeTarget } from '../../../../shared/types'
import { simplifyOpen, type Pt } from './contour'
import {
  blur,
  canny,
  cannyGray,
  morph,
  percentile,
  sobel,
  toGray,
  type Img,
  type Mask
} from './raster'
import { maskBox, type Box } from './target'

/** Luma composited over white (transparent PNG line art keeps its lines). */
export function inkGray(img: Img): Float32Array {
  const { data } = img
  const g = toGray(img)
  for (let i = 0; i < g.length; i++) {
    const a = data[i * 4 + 3] / 255
    g[i] = g[i] * a + 255 * (1 - a)
  }
  return g
}

/** Separable grayscale max/min filter with a (2r+1)^2 square. */
function grayMorph(src: Float32Array, w: number, h: number, r: number, max: boolean): Float32Array {
  const pass = (a: Float32Array, horizontal: boolean): Float32Array => {
    const o = new Float32Array(a.length)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = max ? -Infinity : Infinity
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + k)) : x
          const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + k))
          const s = a[yy * w + xx]
          v = max ? (s > v ? s : v) : s < v ? s : v
        }
        o[y * w + x] = v
      }
    return o
  }
  return pass(pass(src, true), false)
}

/** Black top-hat: closing(L) - L. High on dark strokes up to ~2r+1 px wide, ~0 on flat areas and region edges. */
export function inkResponse(gray: Float32Array, w: number, h: number, r: number): Float32Array {
  const g = blur(gray, w, h, 0.6)
  const closed = grayMorph(grayMorph(g, w, h, r, true), w, h, r, false)
  for (let i = 0; i < g.length; i++) closed[i] -= g[i]
  return closed
}

/** Double threshold: keep weak pixels (>= lo) 8-connected to a strong one (>= hi). */
export function hysteresis(resp: Float32Array, w: number, h: number, lo: number, hi: number): Mask {
  const out = new Uint8Array(w * h)
  const stack: number[] = []
  for (let i = 0; i < resp.length; i++) {
    if (resp[i] < hi || out[i]) continue
    out[i] = 255
    stack.push(i)
    while (stack.length) {
      const p = stack.pop()!
      const x = p % w
      const y = (p / w) | 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if (!out[q] && resp[q] >= lo) {
            out[q] = 255
            stack.push(q)
          }
        }
    }
  }
  return out
}

// neighbours P2..P9 clockwise from north (Zhang-Suen numbering)
const NX = [0, 1, 1, 1, 0, -1, -1, -1]
const NY = [-1, -1, 0, 1, 1, 1, 0, -1]

/** Zhang & Suen (1984) thinning to a 1-px, 8-connected skeleton. */
export function zhangSuen(mask: Mask, w: number, h: number): Mask {
  const m = new Uint8Array(w * h)
  let active: number[] = []
  for (let i = 0; i < m.length; i++)
    if (mask[i]) {
      m[i] = 1
      active.push(i)
    }
  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : m[y * w + x]
  for (let changed = true; changed;) {
    changed = false
    for (const step of [0, 1]) {
      const del: number[] = []
      for (const i of active) {
        if (!m[i]) continue
        const x = i % w
        const y = (i / w) | 0
        const p = NX.map((dx, k) => at(x + dx, y + NY[k]))
        const b = p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + p[7]
        if (b < 2 || b > 6) continue
        let a = 0
        for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) & 7]) a++
        if (a !== 1) continue
        if (
          step === 0
            ? p[0] * p[2] * p[4] || p[2] * p[4] * p[6]
            : p[0] * p[2] * p[6] || p[0] * p[4] * p[6]
        )
          continue
        del.push(i)
      }
      for (const i of del) m[i] = 0
      if (del.length) changed = true
    }
    active = active.filter((i) => m[i])
  }
  for (let i = 0; i < m.length; i++) m[i] = m[i] ? 255 : 0
  return m
}

/** Crossing number: 0 isolated, 1 end point, 2 path, >=3 junction (robust to staircase "triangles"). */
function crossing(s: Mask, w: number, h: number, i: number): number {
  const x = i % w
  const y = (i / w) | 0
  let c = 0
  let any = 0
  for (let k = 0; k < 8; k++) {
    const ax = x + NX[k],
      ay = y + NY[k],
      bx = x + NX[(k + 1) & 7],
      by = y + NY[(k + 1) & 7]
    const a = ax >= 0 && ay >= 0 && ax < w && ay < h && s[ay * w + ax] ? 1 : 0
    const b = bx >= 0 && by >= 0 && bx < w && by < h && s[by * w + bx] ? 1 : 0
    any |= a
    if (!a && b) c++
  }
  return any ? Math.max(c, 1) : 0
}

function neighbours(s: Mask, w: number, h: number, i: number): number[] {
  const x = i % w
  const y = (i / w) | 0
  const out: number[] = []
  // 4-neighbours first: walking prefers them, which keeps staircases from short-cutting
  for (const k of [0, 2, 4, 6, 1, 3, 5, 7]) {
    const nx = x + NX[k],
      ny = y + NY[k]
    if (nx >= 0 && ny >= 0 && nx < w && ny < h && s[ny * w + nx]) out.push(ny * w + nx)
  }
  return out
}

export interface Polyline {
  pts: Pt[]
  closed: boolean
}

/** Skeleton -> polylines between end points / junctions, plus closed loops. Pixel centres in px. */
export function tracePolylines(skel: Mask, w: number, h: number): Polyline[] {
  const cn = new Uint8Array(w * h)
  for (let i = 0; i < cn.length; i++) if (skel[i]) cn[i] = crossing(skel, w, h, i)
  const isNode = (i: number): boolean => cn[i] !== 2
  const used = new Uint8Array(w * h) // path pixels already in a polyline
  const usedEdge = new Set<number>() // node->node direct hops
  const out: Polyline[] = []
  const xy = (i: number): Pt => [i % w, (i / w) | 0]
  const walk = (start: number, first: number): number[] => {
    const path = [start, first]
    let prev = start
    let cur = first
    while (!isNode(cur)) {
      used[cur] = 1
      const nb = neighbours(skel, w, h, cur).filter((q) => q !== prev && !(used[q] && !isNode(q)))
      // skip neighbours that are also adjacent to prev (staircase corner) when another option exists
      const px = prev % w,
        py = (prev / w) | 0
      const far = nb.filter(
        (q) => Math.max(Math.abs((q % w) - px), Math.abs(((q / w) | 0) - py)) > 1
      )
      const next = (far.length ? far : nb)[0]
      if (next === undefined) break
      path.push(next)
      prev = cur
      cur = next
    }
    return path
  }
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i] || !isNode(i)) continue
    if (cn[i] === 0) {
      out.push({ pts: [xy(i)], closed: false })
      continue
    }
    for (const q of neighbours(skel, w, h, i)) {
      if (isNode(q)) {
        const key = Math.min(i, q) * w * h + Math.max(i, q)
        if (usedEdge.has(key)) continue
        usedEdge.add(key)
        out.push({ pts: [xy(i), xy(q)], closed: false })
      } else if (!used[q]) out.push({ pts: walk(i, q).map(xy), closed: false })
    }
  }
  // remaining unvisited path pixels are closed loops (e.g. an eye outline with no junction)
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i] || used[i] || isNode(i)) continue
    const nb = neighbours(skel, w, h, i)
    if (!nb.length) continue
    used[i] = 1
    const path = walk(i, nb[0])
    out.push({ pts: path.map(xy), closed: true })
  }
  return out
}

const polyLength = (p: Pt[], closed: boolean): number => {
  let L = 0
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
  if (closed && p.length > 2)
    L += Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1])
  return L
}

/** Remove spurs: end-point branches shorter than `len` px that end in a junction. */
export function prune(skel: Mask, w: number, h: number, len: number): Mask {
  const s = skel.slice()
  for (const pl of tracePolylines(s, w, h)) {
    if (pl.closed || pl.pts.length < 2) continue
    const a = pl.pts[0],
      b = pl.pts[pl.pts.length - 1]
    const ca = crossing(s, w, h, a[1] * w + a[0])
    const cb = crossing(s, w, h, b[1] * w + b[0])
    const spur = (ca === 1 && cb >= 3) || (cb === 1 && ca >= 3)
    if (!spur || polyLength(pl.pts, false) >= len) continue
    // delete everything but the junction pixel
    for (const p of cb >= 3 ? pl.pts.slice(0, -1) : pl.pts.slice(1)) s[p[1] * w + p[0]] = 0
  }
  return s
}

/** Points every `step` px along a polyline (closed: includes the closing segment). */
export function resample(p: Pt[], step: number, closed: boolean): Pt[] {
  if (p.length < 2) return p.slice()
  const pts = closed ? [...p, p[0]] : p
  const out: Pt[] = []
  let carry = 0
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i],
      b = pts[i + 1]
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1])
    while (carry <= seg) {
      const t = seg ? carry / seg : 0
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
      carry += step
    }
    carry -= seg
  }
  if (!closed) {
    const last = p[p.length - 1]
    const o = out[out.length - 1]
    if (Math.hypot(last[0] - o[0], last[1] - o[1]) > step * 0.5) out.push(last)
  }
  return out
}

/**
 * Illustration test (flat colours + dark ink strokes): most pixels sit in a few colours, and a few % of pixels are
 * strong thin dark strokes. Photos fail the palette test, logos/text fail the ink test.
 */
export function illustrationScore(img: Img): {
  illustration: boolean
  palette: number
  ink: number
  flat: number
} {
  const { width: w, height: h, data } = img
  const bins = new Map<number, number>()
  for (let i = 0; i < w * h; i++) {
    const p = i * 4
    if (data[p + 3] < 128) continue
    const k = ((data[p] >> 3) << 10) | ((data[p + 1] >> 3) << 5) | (data[p + 2] >> 3)
    bins.set(k, (bins.get(k) ?? 0) + 1)
  }
  const counts = [...bins.values()].sort((a, b) => b - a)
  const total = counts.reduce((a, b) => a + b, 0) || 1
  const palette = counts.slice(0, 32).reduce((a, b) => a + b, 0) / total
  const g = inkGray(img)
  const { mag } = sobel(g, w, h)
  let flatN = 0
  for (let i = 0; i < mag.length; i++) if (mag[i] < 16) flatN++
  const r = strokeRadius(w, h)
  const ink = inkResponse(g, w, h, r)
  let inkN = 0
  for (let i = 0; i < ink.length; i++) if (ink[i] > 60) inkN++
  const flat = flatN / (w * h)
  const inkFrac = inkN / (w * h)
  return {
    illustration: palette > 0.55 && flat > 0.5 && inkFrac > 0.004 && inkFrac < 0.3,
    palette,
    ink: inkFrac,
    flat
  }
}

/** Structuring-element radius ~ the widest stroke we still call a line (≈7 px at 1024). */
export const strokeRadius = (w: number, h: number): number =>
  Math.max(2, Math.round(Math.max(w, h) / 300))

export interface Lines {
  /** binary stroke mask before thinning (0/255) */
  mask: Mask
  /** 1-px skeleton (0/255) */
  skeleton: Mask
  polylines: Polyline[]
  /** per-pixel stroke strength 0..1 */
  strength: Float32Array
}

/**
 * Lines from a raster. `detail` 0..1 (default 0.5): low keeps only bold, long strokes (outline, main shapes);
 * high also keeps faint/short ones (hair strands, folds, eyelashes).
 * `lineMap` (optional): a learned line drawing, 0 = ink .. 1 = paper, same size; replaces the top-hat ink map.
 */
export function extractLines(img: Img, detail = 0.5, lineMap?: Float32Array | null): Lines {
  const { width: w, height: h } = img
  const d = Math.min(1, Math.max(0, detail))
  const scale = Math.max(w, h) / 1024
  let resp: Float32Array
  let band: Mask
  if (lineMap) {
    resp = new Float32Array(w * h)
    for (let i = 0; i < resp.length; i++) resp[i] = (1 - lineMap[i]) * 255
    band = threshold(resp, w, h, d)
  } else {
    const g = inkGray(img)
    resp = inkResponse(g, w, h, strokeRadius(w, h))
    let strong = 0
    let inkSum = 0
    for (let i = 0; i < resp.length; i++)
      if (resp[i] > 60) {
        strong++
        inkSum += g[i]
      }
    if (strong < w * h * 0.002) {
      // flat-colour art without ink (logos, text): colour-region boundaries are the lines
      const e = canny(img)
      for (let i = 0; i < resp.length; i++) resp[i] = e[i] ? 200 : 0
      band = threshold(resp, w, h, d)
    } else {
      band = threshold(resp, w, h, d)
      // an ink line that borders a dark fill (navy dress, black hair) merges into it, so the top-hat cannot see it:
      // add luminance edges whose dark side is ink-dark, thickened so they fuse with the ink band before thinning
      const inkLevel = inkSum / strong
      const e = cannyGray(g, w, h, 1)
      const lmin = grayMorph(g, w, h, 2, false)
      const dark = new Uint8Array(w * h)
      for (let i = 0; i < e.length; i++) if (e[i] && lmin[i] <= inkLevel + 35) dark[i] = 255
      const thick = morph(dark, w, h, 1, 'dilate')
      for (let i = 0; i < band.length; i++)
        if (thick[i] && !band[i]) {
          band[i] = 255
          resp[i] = Math.max(resp[i], 120)
        }
    }
  }
  const minLen = Math.max(3, (40 - 34 * d) * scale)
  let skeleton = zhangSuen(band, w, h)
  skeleton = prune(skeleton, w, h, Math.max(2, (14 - 10 * d) * scale))
  const polylines = tracePolylines(skeleton, w, h).filter(
    (p) => polyLength(p.pts, p.closed) >= minLen
  )
  const ref = refLevel(resp)
  const strength = new Float32Array(w * h)
  for (let i = 0; i < resp.length; i++) strength[i] = Math.min(1, resp[i] / ref)
  return { mask: band, skeleton, polylines, strength }
}

const refLevel = (resp: Float32Array): number =>
  Math.max(
    percentile(
      resp.filter((v) => v > 8),
      0.95
    ),
    40
  )

/** detail 0 -> only the strongest strokes, 1 -> faint ones too (hysteresis keeps weak pixels attached to strong). */
function threshold(resp: Float32Array, w: number, h: number, d: number): Mask {
  const hi = refLevel(resp) * (0.55 - 0.35 * d)
  return hysteresis(resp, w, h, hi * 0.45, hi)
}

/**
 * Lines -> ShapeTarget. Only stroke points (no fill): uniform arc-length samples, w = 0.4..1 by stroke strength,
 * colour = the lightest pixel next to the stroke (the fill it bounds; ink itself is black, which drones cannot
 * show), contours = the stroke polylines (DP-simplified; closed loops repeat their first point).
 */
export function lineTarget(
  img: Img,
  lines: Lines,
  o: {
    maxPoints?: number
    depth?: Float32Array | Uint8Array | null
    box?: Box | null
    spacing?: number
    meta: ShapeTarget['meta']
  }
): { target: ShapeTarget; px: Float32Array; spacing: number } {
  const { width: w, height: h, data } = img
  const max = Math.max(1, o.maxPoints ?? 20000)
  const total = lines.polylines.reduce((s, p) => s + polyLength(p.pts, p.closed), 0)
  const step = o.spacing ?? Math.max(1.5, total / max)
  const box = o.box ??
    maskBox(lines.skeleton, w, h) ?? { cx: w / 2, cy: h / 2, size: Math.max(w, h) }
  let lo = 0,
    hi = 0
  if (o.depth) {
    const v: number[] = []
    for (let i = 0; i < lines.mask.length; i += 3) if (lines.mask[i]) v.push(o.depth[i])
    v.sort((a, b) => a - b)
    lo = v[Math.floor(v.length * 0.02)] ?? 0
    hi = v[Math.floor(v.length * 0.98)] ?? 0
  }
  const points: ShapeTarget['points'] = []
  const px: number[] = []
  const polys = [...lines.polylines].sort(
    (a, b) => polyLength(b.pts, b.closed) - polyLength(a.pts, a.closed)
  )
  let s = step
  for (let iter = 0; iter < 20; iter++) {
    points.length = 0
    px.length = 0
    for (const pl of polys)
      for (const [x, y] of resample(pl.pts, s, pl.closed)) {
        const xi = Math.min(w - 1, Math.max(0, Math.round(x)))
        const yi = Math.min(h - 1, Math.max(0, Math.round(y)))
        const p = yi * w + xi
        points.push({
          x: (x - box.cx) / box.size,
          y: -(y - box.cy) / box.size,
          z:
            o.depth && hi - lo > 1e-6
              ? Math.min(1, Math.max(0, (o.depth[p] - lo) / (hi - lo))) - 0.5
              : 0,
          color: sideColor(data, w, h, xi, yi),
          w: 0.4 + 0.6 * lines.strength[p]
        })
        px.push(x, y)
      }
    if (points.length <= max) break
    s *= 1.1
  }
  const contours = polys.map((pl) => {
    const simple = simplifyOpen(pl.closed ? [...pl.pts, pl.pts[0]] : pl.pts, 0.8)
    return simple
  })
  return {
    target: { width: w, height: h, mask: lines.mask, contours, points, meta: o.meta },
    px: Float32Array.from(px),
    spacing: s
  }
}

/** Lightest pixel in the 7x7 window: the colour of the region the stroke bounds (white if all dark). */
function sideColor(
  data: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number
): RGB {
  let best = -1
  let c: RGB = [1, 1, 1]
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const xx = x + dx,
        yy = y + dy
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
      const p = (yy * w + xx) * 4
      if (data[p + 3] < 128) continue
      const l = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
      if (l > best) {
        best = l
        c = [data[p] / 255, data[p + 1] / 255, data[p + 2] / 255]
      }
    }
  return best < 40 ? [1, 1, 1] : c
}
