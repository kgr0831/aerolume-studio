import type { DroneLimits, Formation, RGB, Segment, ShowMetrics, ShowPlan, Vec3, Violation } from '@shared/types'
import { assignSlots } from './assign'
import { launchGrid } from './formation'

// Quintic min-jerk s(τ)=10τ³−15τ⁴+6τ⁵ : peak ds/dτ = 1.875, peak |d²s/dτ²| = 10/√3 ≈ 5.7735, zero vel/acc at both ends.
export const QUINTIC_V = 1.875
export const QUINTIC_A = 5.773502691896258
export const quintic = (t: number): number => t * t * t * (10 + t * (-15 + 6 * t))

export const DEFAULT_LIMITS: DroneLimits = {
  maxSpeed: 8,
  maxVerticalSpeed: 4,
  maxAccel: 3,
  minSeparation: 2,
  maxAltitude: 150
}

export interface PlanInput {
  keyframes: Formation[]
  /** hold time at each keyframe (s); default 4 */
  holds?: number[]
  /** optional manual transition durations INTO keyframe i (s); too short → violations are reported, not hidden */
  transitions?: Array<number | undefined>
  limits?: DroneLimits
  /** launch pad spacing (m) */
  padSpacing?: number
  /** fence: allowed region half extents around origin (m). Positions outside → geofence violation */
  fence?: { halfWidth: number; maxHeight: number; halfDepth: number }
  /** include take-off from and landing on the ground grid (default true) */
  groundOps?: boolean
  /** altitude of the vertical take-off/landing stage above the pad (m) */
  liftAltitude?: number
}

/** Build a full timed show: pad → kf0 → … → kfN → pad, with CAPT assignment and lane detours where needed. */
export function planShow(input: PlanInput): ShowPlan {
  const limits = input.limits ?? DEFAULT_LIMITS
  const n = input.keyframes[0].positions.length
  const ground = input.groundOps ?? true
  const pad = launchGrid(n, input.padSpacing ?? Math.max(limits.minSeparation * 1.5, 2))
  const segments: Segment[] = []
  const keyframes: Formation[] = []

  const lift = input.liftAltitude ?? 8
  const lifted = pad.positions.map((p) => [p[0], lift, p[2]] as Vec3)
  let t = 0
  const push = (paths: Vec3[][], from: RGB[], to: RGB[], kind: Segment['kind'], dur: number): void => {
    if (dur <= 0) return
    segments.push({ t0: t, t1: t + dur, paths, colorsFrom: from, colorsTo: to, kind })
    t += dur
  }
  const vertical = (a: Vec3[], b: Vec3[]): Vec3[][] => a.map((p, i) => [p, b[i]])

  // drone-ordered current state. Ground ops: synchronized vertical climb (no relative motion → no conflicts) first.
  let cur: Vec3[] = ground ? lifted : [...input.keyframes[0].positions]
  let curCol: RGB[] = ground ? pad.colors : input.keyframes[0].colors
  if (ground) {
    const climb = vertical(pad.positions, lifted)
    push(climb, pad.colors, pad.colors, 'transition', requiredDuration(climb, limits))
  }

  input.keyframes.forEach((kf, k) => {
    const perm = assignSlots(cur, kf.positions)
    const goal = perm.map((j) => kf.positions[j])
    const goalCol = perm.map((j) => kf.colors[j])
    const paths = transitionPaths(cur, goal, limits)
    push(paths, curCol, goalCol, 'transition', input.transitions?.[k] ?? requiredDuration(paths, limits))
    push(goal.map((p) => [p, p]), goalCol, goalCol, 'hold', input.holds?.[k] ?? 4)
    keyframes.push({ ...kf, positions: goal, colors: goalCol })
    cur = goal
    curCol = goalCol
  })

  if (ground) {
    const perm = assignSlots(cur, lifted)
    const back = perm.map((j) => lifted[j])
    const home = perm.map((j) => pad.positions[j])
    const paths = transitionPaths(cur, back, limits)
    push(paths, curCol, pad.colors, 'transition', requiredDuration(paths, limits))
    const land = vertical(back, home)
    push(land, pad.colors, pad.colors, 'transition', requiredDuration(land, limits))
  }

  return { droneCount: n, limits, segments, duration: t, keyframes }
}

/** Straight paths; if any pair would come closer than minSeparation, conflicting drones detour through depth lanes. */
function transitionPaths(from: Vec3[], to: Vec3[], limits: DroneLimits): Vec3[][] {
  const direct = from.map((p, i) => [p, to[i]])
  const conflicts = legConflicts(direct.map((w) => [w[0], w[1]]), limits.minSeparation)
  if (conflicts.size === 0) return direct
  // Endpoints closer than √2·minSep break the CAPT guarantee. A few conflicts → 3-leg depth-lane detour for those drones
  // (v1 lane re-planning); lanes are ordered by start depth so detouring drones never cross each other.
  // Many conflicts mean the formation itself is too dense: keep direct paths and let evaluatePlan report it honestly.
  if (conflicts.size > Math.max(8, from.length * 0.1)) return direct
  const ids = [...conflicts].sort((a, b) => from[a][2] - from[b][2] || from[a][0] - from[b][0])
  const lane = limits.minSeparation * 1.5
  const off = new Map<number, number>()
  ids.forEach((d, k) => off.set(d, (k - (ids.length - 1) / 2) * lane + (k >= (ids.length - 1) / 2 ? lane : -lane)))
  return from.map((p, i) => {
    const dz = off.get(i) ?? 0
    const q = to[i]
    return [p, [p[0], p[1], p[2] + dz], [q[0], q[1], q[2] + dz], q]
  })
}

/** drones involved in any pairwise conflict on a synchronized straight leg (analytic closest approach). */
function legConflicts(legs: Array<[Vec3, Vec3]>, minSep: number): Set<number> {
  const out = new Set<number>()
  forEachClosePair(legs, minSep, (i, j) => {
    out.add(i)
    out.add(j)
  })
  return out
}

/**
 * Pairs whose minimum distance during a synchronized straight leg is < minSep.
 * Both drones share s(t), so their relative position is r0 + s·(r1−r0): closest approach has a closed form.
 * Broad phase: uniform grid on swept AABBs.
 */
export function forEachClosePair(
  legs: Array<[Vec3, Vec3]>,
  minSep: number,
  hit: (i: number, j: number, dist: number, s: number) => void
): void {
  const cell = Math.max(minSep * 4, 8)
  const grid = new Map<number, number[]>()
  const lo: Vec3[] = [], hi: Vec3[] = []
  legs.forEach(([a, b], i) => {
    lo[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])]
    hi[i] = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]
    for (let x = Math.floor(lo[i][0] / cell); x <= Math.floor(hi[i][0] / cell); x++)
      for (let y = Math.floor(lo[i][1] / cell); y <= Math.floor(hi[i][1] / cell); y++)
        for (let z = Math.floor(lo[i][2] / cell); z <= Math.floor(hi[i][2] / cell); z++) {
          const key = ((x & 1023) << 20) | ((y & 1023) << 10) | (z & 1023)
          const list = grid.get(key)
          if (list) list.push(i)
          else grid.set(key, [i])
        }
  })
  const seen = new Set<number>()
  const n = legs.length
  for (const list of grid.values())
    for (let a = 0; a < list.length; a++)
      for (let b = a + 1; b < list.length; b++) {
        const i = Math.min(list[a], list[b]), j = Math.max(list[a], list[b])
        const key = i * n + j
        if (seen.has(key)) continue
        seen.add(key)
        if (
          lo[i][0] - hi[j][0] > minSep || lo[j][0] - hi[i][0] > minSep ||
          lo[i][1] - hi[j][1] > minSep || lo[j][1] - hi[i][1] > minSep ||
          lo[i][2] - hi[j][2] > minSep || lo[j][2] - hi[i][2] > minSep
        ) continue
        const [a0, a1] = legs[i], [b0, b1] = legs[j]
        const r0 = [a0[0] - b0[0], a0[1] - b0[1], a0[2] - b0[2]]
        const dr = [a1[0] - b1[0] - r0[0], a1[1] - b1[1] - r0[1], a1[2] - b1[2] - r0[2]]
        const dd = dr[0] ** 2 + dr[1] ** 2 + dr[2] ** 2
        const s = dd < 1e-12 ? 0 : Math.min(1, Math.max(0, -(r0[0] * dr[0] + r0[1] * dr[1] + r0[2] * dr[2]) / dd))
        const d = Math.hypot(r0[0] + s * dr[0], r0[1] + s * dr[1], r0[2] + s * dr[2])
        if (d < minSep) hit(i, j, d, s)
      }
}

/** Shortest duration such that every leg of every drone respects speed and accel limits (legs share equal time). */
export function requiredDuration(paths: Vec3[][], limits: DroneLimits): number {
  const legs = paths[0].length - 1
  let need = 0
  for (const w of paths)
    for (let k = 0; k < legs; k++) {
      const [dx, dy, dz] = [w[k + 1][0] - w[k][0], w[k + 1][1] - w[k][1], w[k + 1][2] - w[k][2]]
      const h = Math.hypot(dx, dz), L = Math.hypot(dx, dy, dz)
      need = Math.max(need, (QUINTIC_V * h) / limits.maxSpeed, (QUINTIC_V * Math.abs(dy)) / limits.maxVerticalSpeed, Math.sqrt((QUINTIC_A * L) / limits.maxAccel))
    }
  return Math.ceil(need * legs * 1.05 * 10) / 10 // 5 % margin, 0.1 s grid
}

/** Positions/colours of all drones at time t into flat Float32Arrays (xyz, rgb). */
export function samplePlan(plan: ShowPlan, t: number, pos: Float32Array, col: Float32Array): void {
  const segs = plan.segments
  let lo = 0, hi = segs.length - 1
  t = Math.min(Math.max(t, 0), plan.duration)
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (segs[mid].t1 < t) lo = mid + 1
    else hi = mid
  }
  const seg = segs[lo]
  const legs = seg.paths[0].length - 1
  const u = seg.t1 > seg.t0 ? (t - seg.t0) / (seg.t1 - seg.t0) : 1
  const k = Math.min(legs - 1, Math.floor(u * legs))
  const s = quintic(u * legs - k)
  const c = quintic(u)
  for (let i = 0; i < plan.droneCount; i++) {
    const a = seg.paths[i][k], b = seg.paths[i][k + 1]
    pos[i * 3] = a[0] + (b[0] - a[0]) * s
    pos[i * 3 + 1] = a[1] + (b[1] - a[1]) * s
    pos[i * 3 + 2] = a[2] + (b[2] - a[2]) * s
    const ca = seg.colorsFrom[i], cb = seg.colorsTo[i]
    col[i * 3] = ca[0] + (cb[0] - ca[0]) * c
    col[i * 3 + 1] = ca[1] + (cb[1] - ca[1]) * c
    col[i * 3 + 2] = ca[2] + (cb[2] - ca[2]) * c
  }
}

export interface BatteryModel {
  /** hover endurance with lights on (min). Typical light-show quads: 15–22 min. */
  enduranceMin: number
  /** extra energy per metre travelled, expressed as hover-seconds per metre */
  hoverSecPerMetre: number
  /** reserve the operator wants to keep (fraction) */
  reserve: number
}
// ponytail: linear energy model (hover time + distance surcharge); swap for a per-airframe power curve when real logs exist.
export const DEFAULT_BATTERY: BatteryModel = { enduranceMin: 18, hoverSecPerMetre: 0.35, reserve: 0.2 }

/** Full analytic validation: separation (continuous), speed/accel peaks, altitude, fence, efficiency, battery. */
export function evaluatePlan(plan: ShowPlan, fence?: PlanInput['fence'], battery: BatteryModel = DEFAULT_BATTERY): ShowMetrics {
  const L = plan.limits
  const violations: Violation[] = []
  const dist = new Float64Array(plan.droneCount)
  let minSep = Infinity, peakSpeed = 0, peakAccel = 0

  for (const seg of plan.segments) {
    const legs = seg.paths[0].length - 1
    const T = (seg.t1 - seg.t0) / legs
    for (let k = 0; k < legs; k++) {
      const leg = seg.paths.map((w) => [w[k], w[k + 1]] as [Vec3, Vec3])
      const t0 = seg.t0 + k * T
      // separation: report the worst encounter per pair, but also track global min with a looser radius
      forEachClosePair(leg, Math.max(L.minSeparation * 3, 6), (i, j, d, s) => {
        minSep = Math.min(minSep, d)
        if (d < L.minSeparation) violations.push({ t: t0 + sInv(s) * T, kind: 'separation', drones: [i, j], value: d, limit: L.minSeparation })
      })
      leg.forEach(([a, b], i) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
        const len = Math.hypot(dx, dy, dz)
        dist[i] += len
        if (T <= 0 || len === 0) return
        const vh = (QUINTIC_V * Math.hypot(dx, dz)) / T, vv = (QUINTIC_V * Math.abs(dy)) / T, acc = (QUINTIC_A * len) / (T * T)
        peakSpeed = Math.max(peakSpeed, (QUINTIC_V * len) / T)
        peakAccel = Math.max(peakAccel, acc)
        const tm = t0 + T / 2
        if (vh > L.maxSpeed + 1e-6) violations.push({ t: tm, kind: 'speed', drones: [i], value: vh, limit: L.maxSpeed })
        if (vv > L.maxVerticalSpeed + 1e-6) violations.push({ t: tm, kind: 'speed', drones: [i], value: vv, limit: L.maxVerticalSpeed })
        if (acc > L.maxAccel + 1e-6) violations.push({ t: t0 + T * 0.21, kind: 'accel', drones: [i], value: acc, limit: L.maxAccel })
      })
      leg.forEach(([, b], i) => {
        if (b[1] > L.maxAltitude) violations.push({ t: t0 + T, kind: 'altitude', drones: [i], value: b[1], limit: L.maxAltitude })
        if (fence && (Math.abs(b[0]) > fence.halfWidth || Math.abs(b[2]) > fence.halfDepth || b[1] > fence.maxHeight))
          violations.push({ t: t0 + T, kind: 'geofence', drones: [i], value: Math.max(Math.abs(b[0]) - fence.halfWidth, Math.abs(b[2]) - fence.halfDepth, b[1] - fence.maxHeight), limit: 0 })
      })
    }
  }

  let total = 0, max = 0
  for (const d of dist) {
    total += d
    max = Math.max(max, d)
  }
  const used = (plan.duration + max * battery.hoverSecPerMetre) / (battery.enduranceMin * 60)
  violations.sort((a, b) => a.t - b.t)
  return {
    chamfer: plan.keyframes.map((k) => k.chamfer ?? NaN),
    minSeparation: Number.isFinite(minSep) ? minSep : Infinity,
    totalDistance: total,
    maxDistance: max,
    peakSpeed,
    peakAccel,
    violations,
    batteryMarginPct: (1 - used - battery.reserve) * 100
  }
}

/** invert the quintic (closest-approach s → time fraction τ) by bisection */
function sInv(s: number): number {
  let lo = 0, hi = 1
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2
    if (quintic(m) < s) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}
