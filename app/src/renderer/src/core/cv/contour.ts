// Contour extraction: Suzuki-Abe border following (outer + hole borders with hierarchy) and
// Douglas-Peucker simplification. Generalises engine/src/cv/contour.c (single Moore trace) to multi-part shapes.

export type Pt = [number, number]

export interface Border {
  points: Pt[]
  hole: boolean
  /** index into the returned array of the enclosing border, -1 for top level */
  parent: number
}

// 8-neighbourhood, counter-clockwise on screen (y down): E, NE, N, NW, W, SW, S, SE.
const DX = [1, 1, 0, -1, -1, -1, 0, 1]
const DY = [0, -1, -1, -1, 0, 1, 1, 1]

/** Suzuki & Abe (1985) border following on a 0/non-zero mask. Points are pixel centres in px. */
export function findBorders(mask: ArrayLike<number>, w: number, h: number): Border[] {
  const W = w + 2
  const f = new Int32Array(W * (h + 2))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (mask[y * w + x]) f[(y + 1) * W + x + 1] = 1
  const off = DX.map((dx, k) => dx + DY[k] * W)
  const dirTo = (from: number, to: number): number => off.indexOf(to - from)
  // meta[nbd]: nbd 1 is the frame (treated as a hole border)
  const meta: Array<{ hole: boolean; parent: number; out: number }> = [
    { hole: true, parent: -1, out: -1 },
    { hole: true, parent: -1, out: -1 }
  ]
  const out: Border[] = []
  let nbd = 1
  for (let i = 1; i <= h; i++) {
    let lnbd = 1
    for (let j = 1; j <= w; j++) {
      const p = i * W + j
      const v = f[p]
      if (v === 0) continue
      let start = -1
      let hole = false
      if (v === 1 && f[p - 1] === 0) start = p - 1
      else if (v >= 1 && f[p + 1] === 0) {
        hole = true
        start = p + 1
        if (v > 1) lnbd = v
      }
      if (start >= 0) {
        nbd++
        const b = meta[lnbd]
        const parentNbd = hole === b.hole ? b.parent : lnbd
        const pts: Pt[] = []
        meta[nbd] = { hole, parent: parentNbd, out: out.length }
        out.push({ points: pts, hole, parent: parentNbd > 1 ? meta[parentNbd].out : -1 })
        // 3.1: clockwise search around p starting after `start`
        const d0 = dirTo(p, start)
        let p1 = -1
        let s = d0
        for (let k = 0; k < 8; k++) {
          s = (s + 7) & 7
          if (f[p + off[s]] !== 0) {
            p1 = p + off[s]
            break
          }
        }
        if (p1 < 0) {
          f[p] = -nbd
          pts.push([j - 1, i - 1])
        } else {
          let p3 = p
          // direction from p3 to p2 (= p1 initially)
          s = dirTo(p, p1)
          for (;;) {
            // 3.3: counter-clockwise search around p3 starting after p2
            const sEnd = s
            let eastZero = false
            let p4 = -1
            for (let k = 1; k <= 8; k++) {
              const d = (sEnd + k) & 7
              const q = p3 + off[d]
              if (f[q] !== 0) {
                p4 = q
                s = d
                break
              }
              if (d === 0) eastZero = true
            }
            if (eastZero) f[p3] = -nbd
            else if (f[p3] === 1) f[p3] = nbd
            pts.push([(p3 % W) - 1, ((p3 / W) | 0) - 1])
            if (p4 === p && p3 === p1) break
            p3 = p4
            s = (s + 4) & 7
          }
        }
      }
      if (f[p] !== 1) lnbd = Math.abs(f[p])
    }
  }
  return out
}

/** Signed shoelace area in px coords (x right, y down). */
export function signedArea(pts: Pt[]): number {
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]
  return a / 2
}

function perpDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len
}

/** Douglas-Peucker on an open polyline (iterative, no recursion depth limits). */
export function simplifyOpen(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice()
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: Array<[number, number]> = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let idx = -1
    let max = eps
    for (let i = a + 1; i < b; i++) {
      const d = perpDist(pts[i], pts[a], pts[b])
      if (d > max) {
        max = d
        idx = i
      }
    }
    if (idx >= 0) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/** Douglas-Peucker on a closed polygon: split at the vertex farthest from the first one. */
export function simplifyClosed(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 4) return pts.slice()
  let far = 0
  let best = -1
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1])
    if (d > best) {
      best = d
      far = i
    }
  }
  const a = simplifyOpen(pts.slice(0, far + 1), eps)
  const b = simplifyOpen([...pts.slice(far), pts[0]], eps)
  return [...a, ...b.slice(1, -1)]
}

/**
 * Contract-ready contours: each outer border (positive area) followed by its holes (negative area),
 * outers sorted by area desc, DP-simplified with `eps` px, borders under `minArea` px² dropped.
 */
export function maskContours(
  mask: ArrayLike<number>,
  w: number,
  h: number,
  eps = 0.8,
  minArea = 4
): { contours: Pt[][]; raw: Border[] } {
  const raw = findBorders(mask, w, h)
  const area = raw.map((b) => Math.abs(signedArea(b.points)))
  const ok = (i: number): boolean => raw[i].points.length >= 3 && area[i] >= minArea
  const outers = raw
    .map((_, i) => i)
    .filter((i) => !raw[i].hole && ok(i))
    .sort((a, b) => area[b] - area[a])
  const contours: Pt[][] = []
  for (const o of outers) {
    contours.push(orient(simplifyClosed(raw[o].points, eps), 1))
    raw.forEach((b, i) => {
      if (b.hole && b.parent === o && ok(i))
        contours.push(orient(simplifyClosed(b.points, eps), -1))
    })
  }
  return { contours, raw }
}

function orient(pts: Pt[], sign: 1 | -1): Pt[] {
  return Math.sign(signedArea(pts)) === sign ? pts : pts.reverse()
}
