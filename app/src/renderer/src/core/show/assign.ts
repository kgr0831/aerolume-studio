import type { Vec3 } from '@shared/types'

/**
 * Assign drones (at `from`) to slots (`to`) minimizing the sum of SQUARED distances.
 * With synchronized straight-line motion this is CAPT (Turpin et al., IJRR 2014): if every start and goal
 * pair is ≥ 2√2·R apart, the resulting trajectories keep ≥ 2R separation — so collisions are avoided by construction.
 * Returns perm where drone i goes to to[perm[i]].
 */
export function assignSlots(from: Vec3[], to: Vec3[]): number[] {
  const n = from.length
  if (to.length !== n) throw new Error('assignSlots: size mismatch')
  // ponytail: exact Hungarian is O(n³) — ~1 s at n=1200 in JS; above that use greedy + 2-opt (loses the CAPT guarantee,
  // validation still catches conflicts). Upgrade path: auction algorithm with ε-scaling in a worker.
  return n <= 1200 ? hungarian(from, to) : greedyTwoOpt(from, to)
}

const sq = (a: Vec3, b: Vec3): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/** Hungarian algorithm with potentials (O(n³)), rows = drones, cols = slots. */
export function hungarian(from: Vec3[], to: Vec3[]): number[] {
  const n = from.length
  const INF = Number.MAX_VALUE
  const u = new Float64Array(n + 1), v = new Float64Array(n + 1)
  const p = new Int32Array(n + 1), way = new Int32Array(n + 1)
  const minv = new Float64Array(n + 1)
  const used = new Uint8Array(n + 1)
  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    minv.fill(INF)
    used.fill(0)
    do {
      used[j0] = 1
      const i0 = p[j0]
      const ai = from[i0 - 1]
      let delta = INF, j1 = 0
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue
        const cur = sq(ai, to[j - 1]) - u[i0] - v[j]
        if (cur < minv[j]) {
          minv[j] = cur
          way[j] = j0
        }
        if (minv[j] < delta) {
          delta = minv[j]
          j1 = j
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta
          v[j] -= delta
        } else minv[j] -= delta
      }
      j0 = j1
    } while (p[j0] !== 0)
    do {
      const j1 = way[j0]
      p[j0] = p[j1]
      j0 = j1
    } while (j0)
  }
  const perm = new Array<number>(n)
  for (let j = 1; j <= n; j++) perm[p[j] - 1] = j - 1
  return perm
}

/** Greedy nearest by sorted edges, then pairwise swap improvement until no gain (bounded passes). */
export function greedyTwoOpt(from: Vec3[], to: Vec3[], passes = 4): number[] {
  const n = from.length
  const order = from.map((_, i) => i).sort((a, b) => from[a][1] - from[b][1] || from[a][0] - from[b][0])
  const slotOrder = to.map((_, i) => i).sort((a, b) => to[a][1] - to[b][1] || to[a][0] - to[b][0])
  const perm = new Array<number>(n)
  order.forEach((d, k) => (perm[d] = slotOrder[k]))
  for (let pass = 0; pass < passes; pass++) {
    let improved = false
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const cur = sq(from[i], to[perm[i]]) + sq(from[j], to[perm[j]])
        const swp = sq(from[i], to[perm[j]]) + sq(from[j], to[perm[i]])
        if (swp + 1e-9 < cur) {
          const t = perm[i]
          perm[i] = perm[j]
          perm[j] = t
          improved = true
        }
      }
    if (!improved) break
  }
  return perm
}
