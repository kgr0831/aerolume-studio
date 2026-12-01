import type { Formation, FormationMode, RGB, ShapeTarget, Vec3 } from '@shared/types'

export interface FormationOptions {
  /** show box the formation must fit (metres) */
  box: { width: number; height: number; depth: number }
  /** altitude of the bottom of the formation (m AGL) */
  baseAltitude: number
  /** single colour override; default samples colours from the source */
  color?: RGB
  name?: string
}

export interface FormationResult extends Formation {
  /** smallest pairwise distance actually achieved (m) — compare with limits.minSeparation */
  achievedSpacing: number
}

/**
 * Pick N well-spread slots from the CV candidates (farthest-point sampling, biased by saliency),
 * then map normalized shape coords into the show box (x right, y up, z towards audience).
 */
export function buildFormation(
  target: ShapeTarget,
  n: number,
  mode: FormationMode,
  opts: FormationOptions
): FormationResult {
  const cand = selectCandidates(target, n, mode)
  if (cand.length < n) throw new Error(`형상 후보점(${cand.length})이 드론 수(${n})보다 적습니다.`)

  const world = buildWorld(cand, mode, opts)
  const { picked, radius } = poissonSelect(world, cand.map((p) => p.w), n)
  // Lloyd evens out the spacing; keep it only if it does not shrink the guaranteed Poisson radius
  const relaxed = lloydRelax(world, picked, 12)
  const positions = minPairDistance(relaxed) >= radius ? relaxed : picked.map((i): Vec3 => [world[i * 3], world[i * 3 + 1], world[i * 3 + 2]])
  const colors: RGB[] = positions.map((p) => opts.color ?? cand[nearest(world, p)].color)

  return {
    name: opts.name ?? 'Formation',
    positions,
    colors,
    chamfer: chamfer(positions, world),
    achievedSpacing: minPairDistance(positions)
  }
}

/** normalized candidates → world metres, fitted into the box with preserved aspect */
function buildWorld(cand: ShapeTarget['points'], mode: FormationMode, opts: FormationOptions): Float64Array {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const p of cand) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  const s = Math.min(opts.box.width / Math.max(maxX - minX, 1e-6), opts.box.height / Math.max(maxY - minY, 1e-6))
  const cx = (minX + maxX) / 2
  const world = new Float64Array(cand.length * 3)
  cand.forEach((p, i) => {
    world[i * 3] = (p.x - cx) * s
    world[i * 3 + 1] = opts.baseAltitude + (p.y - minY) * s
    world[i * 3 + 2] = mode === 'volume' ? p.z * opts.box.depth : 0
  })
  return world
}

function selectCandidates(target: ShapeTarget, n: number, mode: FormationMode): ShapeTarget['points'] {
  const pts = target.points
  if (mode !== 'outline') return pts
  // outline: keep the most edge-like points, but never fewer than 4n so FPS has room
  const sorted = [...pts].sort((a, b) => b.w - a.w)
  const strong = sorted.filter((p) => p.w >= 0.5).length
  return sorted.slice(0, Math.min(sorted.length, Math.max(strong, 4 * n)))
}

/**
 * Greedy Poisson-disk selection with the largest radius r (binary search) that still yields ≥ n points.
 * Guarantees pairwise spacing ≥ r — the property the safety checks actually need. Salient (high w) points go first.
 */
export function poissonSelect(xyz: Float64Array, w: number[], n: number, radiusHint = 1): { picked: number[]; radius: number } {
  const m = xyz.length / 3
  // salient first; equal weights in a fixed pseudo-random order so dropped extras are spread, not clustered
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => w[b] - w[a] || hash(a) - hash(b))
  const run = (r: number, limit: number): number[] => {
    const grid = new Map<number, number[]>()
    const out: number[] = []
    for (const i of order) {
      const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2]
      const cx = Math.floor(x / r), cy = Math.floor(y / r), cz = Math.floor(z / r)
      let ok = true
      for (let dx = -1; dx <= 1 && ok; dx++)
        for (let dy = -1; dy <= 1 && ok; dy++)
          for (let dz = -1; dz <= 1 && ok; dz++)
            for (const j of grid.get(cellKey(cx + dx, cy + dy, cz + dz)) ?? [])
              if ((xyz[j * 3] - x) ** 2 + (xyz[j * 3 + 1] - y) ** 2 + (xyz[j * 3 + 2] - z) ** 2 < r * r) {
                ok = false
                break
              }
      if (!ok) continue
      out.push(i)
      const k = cellKey(cx, cy, cz)
      const l = grid.get(k)
      if (l) l.push(i)
      else grid.set(k, [i])
      if (out.length >= limit) break
    }
    return out
  }
  if (n === Infinity) return { picked: run(radiusHint, Infinity), radius: radiusHint }
  let lo = 1e-4, hi = 1
  while (run(hi, n).length >= n) hi *= 2
  for (let it = 0; it < 28; it++) {
    const mid = (lo + hi) / 2
    if (run(mid, n).length >= n) lo = mid
    else hi = mid
  }
  return { picked: run(lo, n), radius: lo }
}

/** How many drones this shape can hold while keeping the CAPT-safe spacing √2·minSeparation (collision-free by construction). */
export function maxDronesFor(target: ShapeTarget, mode: FormationMode, opts: FormationOptions, minSeparation: number): number {
  const probe = buildWorld(selectCandidates(target, 0, mode), mode, opts)
  return poissonSelect(probe, new Array(probe.length / 3).fill(1), Infinity, Math.SQRT2 * minSeparation).picked.length
}

/** packed integer cell key (10 bits per axis; wrap-around only adds harmless extra candidates) */
const cellKey = (x: number, y: number, z: number): number => ((x & 1023) << 20) | ((y & 1023) << 10) | (z & 1023)

const hash = (i: number): number => ((i * 2654435761) >>> 0) / 4294967296

/**
 * Lloyd / centroidal-Voronoi relaxation over the candidate cloud: every candidate votes for its nearest slot,
 * slots move to the centroid of their votes. Turns FPS's uneven spacing into near-uniform spacing along curves and areas.
 */
export function lloydRelax(world: Float64Array, picked: number[], iters: number): Vec3[] {
  const m = world.length / 3
  let slots: Vec3[] = picked.map((i) => [world[i * 3], world[i * 3 + 1], world[i * 3 + 2]])
  for (let it = 0; it < iters; it++) {
    const sum = slots.map(() => [0, 0, 0, 0])
    const grid = new SlotGrid(slots)
    for (let i = 0; i < m; i++) {
      const j = grid.nearest(world[i * 3], world[i * 3 + 1], world[i * 3 + 2])
      sum[j][0] += world[i * 3]
      sum[j][1] += world[i * 3 + 1]
      sum[j][2] += world[i * 3 + 2]
      sum[j][3]++
    }
    slots = slots.map((p, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : p))
  }
  return slots
}

/** uniform hash grid for nearest-slot queries; falls back to brute force if the ring search finds nothing */
class SlotGrid {
  private cell: number
  private map = new Map<number, number[]>()
  constructor(private slots: Vec3[]) {
    let lo = Infinity, hi = -Infinity
    for (const p of slots) for (const v of p) (lo = Math.min(lo, v)), (hi = Math.max(hi, v))
    this.cell = Math.max((hi - lo) / Math.cbrt(slots.length) / 2, 1e-3)
    slots.forEach((p, i) => {
      const k = this.key(p[0], p[1], p[2])
      const l = this.map.get(k)
      if (l) l.push(i)
      else this.map.set(k, [i])
    })
  }
  private key(x: number, y: number, z: number): number {
    return cellKey(Math.floor(x / this.cell), Math.floor(y / this.cell), Math.floor(z / this.cell))
  }
  nearest(x: number, y: number, z: number): number {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell), cz = Math.floor(z / this.cell)
    let best = -1, bd = Infinity
    for (let r = 0; r <= 6 && (best < 0 || r <= 1 + Math.ceil(Math.sqrt(bd) / this.cell)); r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++)
          for (let dz = -r; dz <= r; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue
            for (const j of this.map.get(cellKey(cx + dx, cy + dy, cz + dz)) ?? []) {
              const p = this.slots[j]
              const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2
              if (d < bd) (bd = d), (best = j)
            }
          }
    if (best >= 0) return best
    this.slots.forEach((p, j) => {
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2
      if (d < bd) (bd = d), (best = j)
    })
    return best
  }
}

function nearest(world: Float64Array, p: Vec3): number {
  let best = 0, bd = Infinity
  for (let i = 0; i < world.length / 3; i++) {
    const d = d2(p, world, i)
    if (d < bd) (bd = d), (best = i)
  }
  return best
}

/** Symmetric (non-squared) Chamfer distance between slots and a dense reference cloud (subsampled to ≤4000). */
export function chamfer(slots: Vec3[], ref: Float64Array): number {
  const m = ref.length / 3
  const step = Math.max(1, Math.floor(m / 4000))
  let a = 0, b = 0, cnt = 0
  for (const p of slots) {
    let best = Infinity
    for (let i = 0; i < m; i += step) best = Math.min(best, d2(p, ref, i))
    a += Math.sqrt(best)
  }
  for (let i = 0; i < m; i += step) {
    let best = Infinity
    for (const p of slots) best = Math.min(best, d2(p, ref, i))
    b += Math.sqrt(best)
    cnt++
  }
  return a / slots.length / 2 + b / cnt / 2
}

const d2 = (p: Vec3, r: Float64Array, i: number): number =>
  (p[0] - r[i * 3]) ** 2 + (p[1] - r[i * 3 + 1]) ** 2 + (p[2] - r[i * 3 + 2]) ** 2

export function minPairDistance(p: Vec3[]): number {
  let best = Infinity
  for (let i = 0; i < p.length; i++)
    for (let j = i + 1; j < p.length; j++) {
      const d = (p[i][0] - p[j][0]) ** 2 + (p[i][1] - p[j][1]) ** 2 + (p[i][2] - p[j][2]) ** 2
      if (d < best) best = d
    }
  return Math.sqrt(best)
}

/** Ground launch pad grid centred under the show, rows along z (towards audience). */
export function launchGrid(n: number, spacing: number, name = '이륙 그리드'): Formation {
  const cols = Math.ceil(Math.sqrt(n * 2)) // wide, shallow pad
  const rows = Math.ceil(n / cols)
  const positions: Vec3[] = []
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols
    positions.push([(c - (cols - 1) / 2) * spacing, 0, (r - (rows - 1) / 2) * spacing])
  }
  return { name, positions, colors: positions.map(() => [0.25, 0.3, 0.4] as RGB) }
}
