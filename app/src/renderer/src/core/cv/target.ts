// Mask (+ optional depth) -> ShapeTarget: classic segmentation entry points, point sampling, normalisation.
// Pure TS: shared by the worker (ML + classic), main-thread textToTarget, and Node tests.

import type { RGB, ShapeTarget } from '../../../../shared/types'
import {
  alphaMask,
  canny,
  cleanMask,
  components,
  edgeStrength,
  morph,
  thresholdMask,
  type Img,
  type Mask
} from './raster'
import { maskContours, type Border } from './contour'

/** Normalisation frame: px -> x = (px - cx) / size, y = -(py - cy) / size. */
export interface Box {
  cx: number
  cy: number
  size: number
}

export function maskBox(mask: Mask, w: number, h: number): Box | null {
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) + 1 }
}

export function unionBox(boxes: Array<Box | null>): Box | null {
  const b = boxes.filter((x): x is Box => !!x)
  if (!b.length) return null
  const x0 = Math.min(...b.map((q) => q.cx - q.size / 2))
  const x1 = Math.max(...b.map((q) => q.cx + q.size / 2))
  const y0 = Math.min(...b.map((q) => q.cy - q.size / 2))
  const y1 = Math.max(...b.map((q) => q.cy + q.size / 2))
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) }
}

/** Classic (model-free) silhouette: alpha if transparent, else Otsu/adaptive threshold, then cleanup. */
export function segmentClassic(
  img: Img,
  opts: { method?: 'otsu' | 'adaptive'; keepAt?: number[] } = {}
): Mask {
  const raw = alphaMask(img) ?? thresholdMask(img, opts.method ?? 'otsu')
  return cleanMask(raw, img.width, img.height, {
    radius: Math.max(1, Math.round(Math.max(img.width, img.height) / 512)),
    keepAt: opts.keepAt
  })
}

export interface Candidate {
  mask: Mask
  score: number
}

export function iou(a: Mask, b: Mask): number {
  let i = 0
  let u = 0
  for (let k = 0; k < a.length; k++) {
    if (a[k] && b[k]) i++
    if (a[k] || b[k]) u++
  }
  return u ? i / u : 0
}

/** Fraction of the 1-px frame border inside the mask: backgrounds cover most of it, subjects little. */
export function borderCoverage(m: Mask, w: number, h: number): number {
  let c = 0
  for (let x = 0; x < w; x++) c += (m[x] ? 1 : 0) + (m[(h - 1) * w + x] ? 1 : 0)
  for (let y = 1; y < h - 1; y++) c += (m[y * w] ? 1 : 0) + (m[y * w + w - 1] ? 1 : 0)
  return c / (2 * w + 2 * (h - 2))
}

/**
 * Choose the subject among box-prompted SAM candidates. SAM is not a saliency model: on flat-background
 * graphics it tends to return the background, so there the classic mask wins unless SAM agrees with it.
 */
export function pickSubject(
  cands: Candidate[],
  classic: Mask,
  w: number,
  h: number,
  flat: boolean
): { mask: Mask; from: 'sam' | 'classic' } {
  const n = w * h
  const best = cands
    .filter((c) => {
      const f = c.mask.reduce((a, v) => a + (v ? 1 : 0), 0) / n
      return f > 0.001 && f < 0.92 && borderCoverage(c.mask, w, h) < 0.5
    })
    .sort((a, b) => b.score - a.score)[0]
  if (!best || (flat && iou(best.mask, classic) < 0.5)) return { mask: classic, from: 'classic' }
  return { mask: best.mask, from: 'sam' }
}

/** Line-art strokes: Canny edges (optionally inside a dilated subject mask, plus its outline), specks removed. */
export function lineArt(img: Img, subject?: Mask | null): Mask {
  const { width: w, height: h } = img
  const e = canny(img)
  if (subject) {
    const roi = morph(subject, w, h, 2, 'dilate')
    const inner = morph(subject, w, h, 1, 'erode')
    for (let i = 0; i < e.length; i++)
      e[i] = (e[i] && roi[i]) || (subject[i] && !inner[i]) ? 255 : 0
  }
  const cc = components(e, w, h, 255, 8)
  const min = Math.max(6, Math.round(Math.max(w, h) / 100))
  for (let i = 0; i < e.length; i++) if (e[i] && cc.areas[cc.labels[i]] < min) e[i] = 0
  return e
}

export interface SampleOpts {
  maxPoints?: number
  /** stroke mode (line art): sample the mask pixels themselves with blue noise, no interior fill */
  lines?: boolean
  /** per-pixel relative depth (larger = closer), same size as the image */
  depth?: Float32Array | Uint8Array | null
  /** per-pixel importance 0..1 for interior weights; computed from Sobel if omitted */
  edges?: Float32Array | null
  /** normalisation frame override (video: union of all frames) */
  box?: Box | null
  /** grid spacing override in px (video: shared across frames) */
  spacing?: number
  meta: ShapeTarget['meta']
}

export interface Sampled {
  target: ShapeTarget
  /** sample positions in px, interleaved x,y (same order as target.points) */
  px: Float32Array
  spacing: number
}

type P = ShapeTarget['points'][number]

/**
 * Turn a foreground mask into a ShapeTarget.
 * Region mode: outline points every s/2 along every border (w=1) + hex-grid interior every s (w from edge detail).
 * Spacing s is solved so the total stays <= maxPoints (default 20k).
 */
export function sampleTarget(img: Img, mask: Mask, o: SampleOpts): Sampled {
  const { width: w, height: h, data } = img
  const max = Math.max(1, o.maxPoints ?? 20000)
  const { contours, raw } = maskContours(mask, w, h)
  const box = o.box ?? maskBox(mask, w, h) ?? { cx: w / 2, cy: h / 2, size: Math.max(w, h) }
  let area = 0
  for (let i = 0; i < mask.length; i++) if (mask[i]) area++
  const perim = raw.reduce((s, b) => s + b.points.length, 0)
  const zOf = depthNormaliser(mask, o.depth)
  const edges = o.lines ? null : (o.edges ?? edgeStrength(img))

  let s = o.spacing ?? (o.lines ? Math.max(1, area / max) : solveSpacing(area, perim, max))
  let pts: number[] = []
  let wts: number[] = []
  for (let iter = 0; iter < 30; iter++) {
    pts = []
    wts = []
    if (o.lines) blueNoise(mask, w, h, s, pts)
    else {
      outline(raw, s / 2, pts)
      for (let i = 0; i < pts.length; i += 2) wts.push(1)
      interior(mask, w, h, s, pts)
    }
    if (pts.length / 2 <= max) break
    s *= 1.12
  }

  const points: P[] = []
  for (let i = 0, k = 0; i < pts.length; i += 2, k++) {
    const x = pts[i]
    const y = pts[i + 1]
    const p =
      Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))
    const e = edges ? edges[p] : 1
    points.push({
      x: (x - box.cx) / box.size,
      y: -(y - box.cy) / box.size,
      z: zOf(p),
      color: [data[p * 4] / 255, data[p * 4 + 1] / 255, data[p * 4 + 2] / 255] as RGB,
      w: k < wts.length ? wts[k] : o.lines ? 0.5 + 0.5 * e : 0.15 + 0.85 * e
    })
  }
  return {
    target: { width: w, height: h, mask, contours, points, meta: o.meta },
    px: Float32Array.from(pts),
    spacing: s
  }
}

/** Interior hex grid count A/(0.866 s^2) plus outline count 2L/s = max  ->  s. */
function solveSpacing(area: number, perim: number, max: number): number {
  const a = area / 0.866
  const b = 2 * perim
  return Math.max(1, (b + Math.sqrt(b * b + 4 * max * a)) / (2 * max))
}

function outline(raw: Border[], step: number, out: number[]): void {
  for (const b of raw) {
    const p = b.points
    if (p.length < 3) {
      out.push(p[0][0], p[0][1])
      continue
    }
    let carry = 0
    for (let i = 0; i < p.length; i++) {
      const a = p[i]
      const c = p[(i + 1) % p.length]
      const seg = Math.hypot(c[0] - a[0], c[1] - a[1])
      while (carry <= seg) {
        const t = seg ? carry / seg : 0
        out.push(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t)
        carry += step
      }
      carry -= seg
    }
  }
}

function interior(mask: Mask, w: number, h: number, s: number, out: number[]): void {
  const edge = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (
        mask[i] &&
        (x === 0 ||
          y === 0 ||
          x === w - 1 ||
          y === h - 1 ||
          !mask[i - 1] ||
          !mask[i + 1] ||
          !mask[i - w] ||
          !mask[i + w])
      )
        edge[i] = 255
    }
  const band = morph(edge, w, h, Math.max(0, Math.round(s * 0.4)), 'dilate')
  const dy = s * 0.8660254
  for (let r = 0, y = s / 2; y < h; r++, y += dy) {
    for (let x = r & 1 ? s : s / 2; x < w; x += s) {
      const xi = Math.round(x)
      const yi = Math.round(y)
      if (xi >= w || yi >= h) continue
      const i = yi * w + xi
      if (mask[i] && !band[i]) out.push(x, y)
    }
  }
}

/** Greedy Poisson-disk subsample of mask pixels (raster order), min distance s. */
function blueNoise(mask: Mask, w: number, h: number, s: number, out: number[]): void {
  const cell = s / Math.SQRT2
  const gw = Math.ceil(w / cell) + 1
  const gh = Math.ceil(h / cell) + 1
  const grid = new Int32Array(gw * gh).fill(-1)
  const s2 = s * s
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue
      const gx = Math.floor(x / cell)
      const gy = Math.floor(y / cell)
      let ok = true
      for (let j = Math.max(0, gy - 2); ok && j <= Math.min(gh - 1, gy + 2); j++)
        for (let i = Math.max(0, gx - 2); i <= Math.min(gw - 1, gx + 2); i++) {
          const q = grid[j * gw + i]
          if (q >= 0 && (out[q] - x) ** 2 + (out[q + 1] - y) ** 2 < s2) {
            ok = false
            break
          }
        }
      if (ok) {
        grid[gy * gw + gx] = out.length
        out.push(x, y)
      }
    }
}

/** Relative depth -> z in [-0.5, 0.5] using the 2nd..98th percentile inside the mask (robust to outliers). */
function depthNormaliser(
  mask: Mask,
  depth: Float32Array | Uint8Array | null | undefined
): (p: number) => number {
  if (!depth) return () => 0
  const v: number[] = []
  for (let i = 0; i < mask.length; i += mask.length > 400000 ? 7 : 1) if (mask[i]) v.push(depth[i])
  v.sort((a, b) => a - b)
  if (v.length < 2) return () => 0
  const lo = v[Math.floor(v.length * 0.02)]
  const hi = v[Math.floor(v.length * 0.98)]
  if (hi - lo < 1e-6) return () => 0
  return (p) => Math.min(1, Math.max(0, (depth[p] - lo) / (hi - lo))) - 0.5
}
