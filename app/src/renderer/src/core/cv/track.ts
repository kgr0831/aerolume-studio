// Temporal correspondence for video: pyramidal Lucas-Kanade (Bouguet) with forward-backward check,
// mask-moment fallback for textureless points, greedy nearest association, track chaining and smoothing.
// ponytail: classical LK + per-frame resampling. Upgrade path: learned point tracker (CoTracker3 is CC-BY-NC,
// TAPNext/ SEA-RAFT ONNX not yet on the hub) behind the same `predict` step — see docs/research/CV_FRONTIER_RESEARCH.md.

import type { ShapeSequence, ShapeTarget } from '../../../../shared/types'
import { blur, toGray, type Img, type Mask } from './raster'
import { lineTarget, polylineBox, type Lines } from './lines'
import { maskBox, sampleTarget, unionBox, type Sampled } from './target'

export interface Level {
  w: number
  h: number
  I: Float32Array
  gx: Float32Array
  gy: Float32Array
}

export function buildPyramid(gray: Float32Array, w: number, h: number, levels = 4): Level[] {
  const out: Level[] = []
  let I = blur(gray, w, h, 0.8)
  for (let l = 0; l < levels; l++) {
    const gx = new Float32Array(w * h)
    const gy = new Float32Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        gx[i] = (I[y * w + Math.min(w - 1, x + 1)] - I[y * w + Math.max(0, x - 1)]) / 2
        gy[i] = (I[Math.min(h - 1, y + 1) * w + x] - I[Math.max(0, y - 1) * w + x]) / 2
      }
    out.push({ w, h, I, gx, gy })
    if (w < 32 || h < 32) break
    const W = w >> 1
    const H = h >> 1
    const next = new Float32Array(W * H)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = 2 * y * w + 2 * x
        next[y * W + x] = (I[i] + I[i + 1] + I[i + w] + I[i + w + 1]) / 4
      }
    I = next
    w = W
    h = H
  }
  return out
}

function bilinear(a: Float32Array, w: number, h: number, x: number, y: number): number {
  x = Math.min(w - 1.001, Math.max(0, x))
  y = Math.min(h - 1.001, Math.max(0, y))
  const x0 = x | 0
  const y0 = y | 0
  const fx = x - x0
  const fy = y - y0
  const i = y0 * w + x0
  return (
    (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fy
  )
}

/** Track px points (interleaved x,y) from `A` to `B`. ok[i]=0 when ill-conditioned or out of frame. */
export function lucasKanade(
  A: Level[],
  B: Level[],
  pts: Float32Array,
  half = 4,
  iters = 12
): { out: Float32Array; ok: Uint8Array } {
  const n = pts.length / 2
  const out = new Float32Array(pts.length)
  const ok = new Uint8Array(n).fill(1)
  const side = 2 * half + 1
  const area = side * side
  const Iw = new Float32Array(area)
  const Xw = new Float32Array(area)
  const Yw = new Float32Array(area)
  const L = Math.min(A.length, B.length)
  for (let k = 0; k < n; k++) {
    let gxv = 0
    let gyv = 0
    for (let l = L - 1; l >= 0; l--) {
      const a = A[l]
      const b = B[l]
      const sc = 1 / (1 << l)
      const px = pts[2 * k] * sc
      const py = pts[2 * k + 1] * sc
      let Gxx = 0,
        Gxy = 0,
        Gyy = 0
      for (let j = 0, q = 0; j < side; j++)
        for (let i = 0; i < side; i++, q++) {
          const x = px + i - half
          const y = py + j - half
          Iw[q] = bilinear(a.I, a.w, a.h, x, y)
          const ix = (Xw[q] = bilinear(a.gx, a.w, a.h, x, y))
          const iy = (Yw[q] = bilinear(a.gy, a.w, a.h, x, y))
          Gxx += ix * ix
          Gxy += ix * iy
          Gyy += iy * iy
        }
      const det = Gxx * Gyy - Gxy * Gxy
      const minEig = (Gxx + Gyy - Math.sqrt((Gxx - Gyy) ** 2 + 4 * Gxy * Gxy)) / 2 / area
      if (minEig < 0.5 || det < 1e-9) {
        if (l === 0) ok[k] = 0
        gxv *= l > 0 ? 2 : 1
        gyv *= l > 0 ? 2 : 1
        continue
      }
      let vx = 0
      let vy = 0
      for (let it = 0; it < iters; it++) {
        let bx = 0
        let by = 0
        for (let j = 0, q = 0; j < side; j++)
          for (let i = 0; i < side; i++, q++) {
            const dI =
              Iw[q] - bilinear(b.I, b.w, b.h, px + i - half + gxv + vx, py + j - half + gyv + vy)
            bx += dI * Xw[q]
            by += dI * Yw[q]
          }
        const ex = (Gyy * bx - Gxy * by) / det
        const ey = (Gxx * by - Gxy * bx) / det
        vx += ex
        vy += ey
        if (ex * ex + ey * ey < 1e-4) break
      }
      if (l > 0) {
        gxv = 2 * (gxv + vx)
        gyv = 2 * (gyv + vy)
      } else {
        gxv += vx
        gyv += vy
      }
    }
    const x = (out[2 * k] = pts[2 * k] + gxv)
    const y = (out[2 * k + 1] = pts[2 * k + 1] + gyv)
    if (!(x >= 0 && y >= 0 && x <= A[0].w - 1 && y <= A[0].h - 1)) ok[k] = 0
  }
  return { out, ok }
}

/** Similarity motion (centroid shift + sqrt-area scale) between two masks: the textureless-region fallback. */
export function momentMotion(
  m0: Mask,
  m1: Mask,
  w: number
): (x: number, y: number) => [number, number] {
  const mom = (m: Mask): [number, number, number] => {
    let a = 0,
      sx = 0,
      sy = 0
    for (let i = 0; i < m.length; i++)
      if (m[i]) {
        a++
        sx += i % w
        sy += (i / w) | 0
      }
    return a ? [a, sx / a, sy / a] : [0, 0, 0]
  }
  const [a0, x0, y0] = mom(m0)
  const [a1, x1, y1] = mom(m1)
  if (!a0 || !a1) return (x, y) => [x, y]
  const k = Math.sqrt(a1 / a0)
  return (x, y) => [x1 + (x - x0) * k, y1 + (y - y0) * k]
}

/** Predict where each point of frame A lands in frame B: LK where reliable (FB error < 1px), moments otherwise. */
export function predict(
  A: Level[],
  B: Level[],
  pts: Float32Array,
  fallback: (x: number, y: number) => [number, number]
): Float32Array {
  const fw = lucasKanade(A, B, pts)
  const bw = lucasKanade(B, A, fw.out)
  const out = new Float32Array(pts.length)
  for (let k = 0; k < pts.length / 2; k++) {
    const fb = Math.hypot(bw.out[2 * k] - pts[2 * k], bw.out[2 * k + 1] - pts[2 * k + 1])
    if (fw.ok[k] && bw.ok[k] && fb < 1) {
      out[2 * k] = fw.out[2 * k]
      out[2 * k + 1] = fw.out[2 * k + 1]
    } else [out[2 * k], out[2 * k + 1]] = fallback(pts[2 * k], pts[2 * k + 1])
  }
  return out
}

/** Greedy one-to-one nearest association within `radius`. Returns map[i] = index in `next` or -1. */
export function associate(pred: Float32Array, next: Float32Array, radius: number): Int32Array {
  const n = pred.length / 2
  const m = next.length / 2
  const map = new Int32Array(n).fill(-1)
  const cell = radius
  const grid = new Map<number, number[]>()
  const key = (gx: number, gy: number): number => gx * 73856093 + gy * 19349663
  for (let j = 0; j < m; j++) {
    const k = key(Math.floor(next[2 * j] / cell), Math.floor(next[2 * j + 1] / cell))
    const list = grid.get(k)
    if (list) list.push(j)
    else grid.set(k, [j])
  }
  const pairs: Array<[number, number, number]> = []
  for (let i = 0; i < n; i++) {
    const x = pred[2 * i]
    const y = pred[2 * i + 1]
    const gx = Math.floor(x / cell)
    const gy = Math.floor(y / cell)
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const j of grid.get(key(gx + a, gy + b)) ?? []) {
          const d = Math.hypot(next[2 * j] - x, next[2 * j + 1] - y)
          if (d <= radius) pairs.push([d, i, j])
        }
  }
  pairs.sort((p, q) => p[0] - q[0])
  const used = new Uint8Array(m)
  for (const [, i, j] of pairs)
    if (map[i] < 0 && !used[j]) {
      map[i] = j
      used[j] = 1
    }
  return map
}

/** Chain per-transition maps into tracks[k][f] (index into frame f points, or -1). Unmatched points start new tracks. */
export function chainTracks(maps: Int32Array[], counts: number[]): number[][] {
  const F = counts.length
  const tracks: number[][] = []
  let owner = new Int32Array(counts[0] ?? 0)
  for (let i = 0; i < (counts[0] ?? 0); i++) {
    owner[i] = tracks.length
    tracks.push(Array.from({ length: F }, (_, f) => (f === 0 ? i : -1)))
  }
  for (let f = 0; f + 1 < F; f++) {
    const next = new Int32Array(counts[f + 1]).fill(-1)
    for (let i = 0; i < counts[f]; i++) {
      const j = maps[f][i]
      if (j >= 0) {
        tracks[owner[i]][f + 1] = j
        next[j] = owner[i]
      }
    }
    for (let j = 0; j < counts[f + 1]; j++)
      if (next[j] < 0) {
        next[j] = tracks.length
        tracks.push(Array.from({ length: F }, (_, g) => (g === f + 1 ? j : -1)))
      }
    owner = next
  }
  return tracks
}

/** Per-pixel majority vote over frames f-1, f, f+1 (removes single-frame segmentation flicker). */
export function temporalMajority(masks: Mask[]): Mask[] {
  return masks.map((m, f) => {
    const a = masks[f - 1] ?? m
    const c = masks[f + 1] ?? m
    const o = new Uint8Array(m.length)
    for (let i = 0; i < m.length; i++)
      o[i] = (a[i] ? 1 : 0) + (m[i] ? 1 : 0) + (c[i] ? 1 : 0) >= 2 ? 255 : 0
    return o
  })
}

export interface SeqFrame {
  t: number
  img: Img
  mask: Mask
  depth?: Float32Array | Uint8Array | null
  /** line-art frames: strokes to sample instead of the mask */
  lines?: Lines | null
}

/**
 * Frames (+ per-frame masks) -> ShapeSequence with a shared normalisation box and grid spacing, tracks from
 * LK + association, and z smoothed along tracks.
 */
export function buildSequence(
  frames: SeqFrame[],
  o: {
    maxPoints?: number
    smooth?: boolean
    meta: ShapeTarget['meta']
    onProgress?: (p: number) => void
  }
): ShapeSequence {
  if (!frames.length) return { frames: [], tracks: [] }
  const { width: w, height: h } = frames[0].img
  // thin strokes would be erased by a majority vote, so line art skips mask smoothing
  const strokes = frames.some((f) => f.lines)
  const masks =
    o.smooth === false || strokes
      ? frames.map((f) => f.mask)
      : temporalMajority(frames.map((f) => f.mask))
  const box = unionBox(
    frames.map((f, i) => (f.lines ? polylineBox(f.lines.polylines) : maskBox(masks[i], w, h)))
  )
  // biggest frame decides the shared spacing: stroke length for line art, area otherwise
  const areas = frames.map((f, i) =>
    f.lines
      ? f.lines.polylines.reduce((s, p) => s + p.pts.length, 0)
      : masks[i].reduce((s, v) => s + (v ? 1 : 0), 0)
  )
  const big = areas.indexOf(Math.max(...areas))
  const sample = (i: number, spacing?: number): Sampled => {
    const f = frames[i]
    const opts = { maxPoints: o.maxPoints ?? 5000, box, meta: o.meta, depth: f.depth, spacing }
    return f.lines ? lineTarget(f.img, f.lines, opts) : sampleTarget(f.img, masks[i], opts)
  }
  const spacing = sample(big).spacing
  const sampled = frames.map((_, i) => sample(i, spacing))

  const maps: Int32Array[] = []
  let prev = buildPyramid(toGray(frames[0].img), w, h)
  for (let f = 0; f + 1 < frames.length; f++) {
    const next = buildPyramid(toGray(frames[f + 1].img), w, h)
    const pred = predict(prev, next, sampled[f].px, momentMotion(masks[f], masks[f + 1], w))
    maps.push(associate(pred, sampled[f + 1].px, Math.max(2, sampled[f + 1].spacing)))
    prev = next
    o.onProgress?.((f + 1) / (frames.length - 1))
  }
  const tracks = chainTracks(
    maps,
    sampled.map((s) => s.px.length / 2)
  )

  // z smoothing along tracks (depth flicker is the dominant temporal artefact of monocular depth)
  const z = sampled.map((s) => s.target.points.map((p) => p.z))
  for (const tr of tracks)
    for (let f = 0; f < tr.length; f++) {
      const i = tr[f]
      if (i < 0) continue
      const a = f > 0 && tr[f - 1] >= 0 ? z[f - 1][tr[f - 1]] : z[f][i]
      const c = f + 1 < tr.length && tr[f + 1] >= 0 ? z[f + 1][tr[f + 1]] : z[f][i]
      sampled[f].target.points[i].z = (a + 2 * z[f][i] + c) / 4
    }
  return { frames: frames.map((f, i) => ({ t: f.t, target: sampled[i].target })), tracks }
}
