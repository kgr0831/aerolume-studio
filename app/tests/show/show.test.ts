import { describe, expect, it } from 'vitest'
import type { ShapeTarget, Vec3 } from '@shared/types'
import { maxDronesFor, buildFormation, hungarian, planShow, samplePlan, evaluatePlan, DEFAULT_LIMITS, quintic } from '@renderer/core/show'

/** synthetic CV output: ring (edges w=1) + disk interior (w=0.2) */
function ringTarget(): ShapeTarget {
  const points: ShapeTarget['points'] = []
  for (let i = 0; i < 2000; i++) {
    const a = (i / 2000) * Math.PI * 2
    points.push({ x: 0.4 * Math.cos(a), y: 0.4 * Math.sin(a), z: 0, color: [0, 0.8, 1], w: 1 })
  }
  for (let i = 0; i < 3000; i++) {
    const r = 0.38 * Math.sqrt((i + 0.5) / 3000), a = i * 2.39996
    points.push({ x: r * Math.cos(a), y: r * Math.sin(a), z: 0, color: [1, 1, 1], w: 0.2 })
  }
  return { width: 512, height: 512, contours: [], points, meta: { pipeline: 'test', models: [], ms: 0, device: 'classic' } }
}

const box = { width: 100, height: 100, depth: 20 }

describe('show engine', () => {
  it('hungarian matches brute force on small instances', () => {
    let seed = 7
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 50
    for (let trial = 0; trial < 20; trial++) {
      const a: Vec3[] = Array.from({ length: 6 }, () => [rnd(), rnd(), rnd()])
      const b: Vec3[] = Array.from({ length: 6 }, () => [rnd(), rnd(), rnd()])
      const cost = (p: number[]): number => p.reduce((s, j, i) => s + (a[i][0] - b[j][0]) ** 2 + (a[i][1] - b[j][1]) ** 2 + (a[i][2] - b[j][2]) ** 2, 0)
      let best = Infinity
      const perm = (arr: number[], k: number): void => {
        if (k === arr.length) return void (best = Math.min(best, cost(arr)))
        for (let i = k; i < arr.length; i++) {
          ;[arr[k], arr[i]] = [arr[i], arr[k]]
          perm(arr, k + 1)
          ;[arr[k], arr[i]] = [arr[i], arr[k]]
        }
      }
      perm([0, 1, 2, 3, 4, 5], 0)
      expect(cost(hungarian(a, b))).toBeCloseTo(best, 6)
    }
  })

  it('outline formation: exact N, well spread, low chamfer', () => {
    const f = buildFormation(ringTarget(), 100, 'outline', { box, baseAltitude: 40 })
    expect(f.positions).toHaveLength(100)
    expect(f.achievedSpacing).toBeGreaterThan(2.2) // ring circumference ≈ 314 m / 100
    expect(f.chamfer!).toBeLessThan(2)
    for (const p of f.positions) expect(p[1]).toBeGreaterThanOrEqual(39.9)
  })

  it('full show: CAPT transitions are collision-free and within dynamic limits', () => {
    const opts = { box, baseAltitude: 40 }
    const n = Math.min(maxDronesFor(ringTarget(), 'outline', opts, DEFAULT_LIMITS.minSeparation), 150)
    expect(n).toBeGreaterThan(60)
    const ring = buildFormation(ringTarget(), n, 'outline', { ...opts, name: 'ring' })
    const disk = buildFormation(ringTarget(), n, 'fill', { ...opts, name: 'disk' })
    expect(ring.achievedSpacing).toBeGreaterThanOrEqual(Math.SQRT2 * DEFAULT_LIMITS.minSeparation - 1e-6)
    const plan = planShow({ keyframes: [ring, disk, ring], limits: DEFAULT_LIMITS })
    const m = evaluatePlan(plan)
    expect(m.violations.filter((v) => v.kind !== 'separation')).toEqual([])
    expect(m.violations.filter((v) => v.kind === 'separation')).toEqual([])
    expect(m.minSeparation).toBeGreaterThanOrEqual(DEFAULT_LIMITS.minSeparation)
    expect(plan.duration).toBeGreaterThan(20)
    expect(m.batteryMarginPct).toBeGreaterThan(0)
  })

  it('sampling hits waypoints exactly at segment ends and stays continuous', () => {
    const ring = buildFormation(ringTarget(), 50, 'outline', { box, baseAltitude: 30 })
    const plan = planShow({ keyframes: [ring] })
    const pos = new Float32Array(150), col = new Float32Array(150)
    const hold = plan.segments.find((s) => s.kind === 'hold')!
    samplePlan(plan, hold.t0 + 0.01, pos, col)
    expect(pos[1]).toBeCloseTo(hold.paths[0][0][1], 3)
    samplePlan(plan, 0, pos, col)
    expect(pos[1]).toBeCloseTo(0, 6)
    expect(quintic(0.5)).toBeCloseTo(0.5, 9)
  })

  it('too-short manual transition is reported as speed/accel violations, not hidden', () => {
    const ring = buildFormation(ringTarget(), 60, 'outline', { box, baseAltitude: 60 })
    const plan = planShow({ keyframes: [ring], transitions: [2] })
    const kinds = new Set(evaluatePlan(plan).violations.map((v) => v.kind))
    expect(kinds.has('speed') || kinds.has('accel')).toBe(true)
  })
})

describe('templates', () => {
  it('every template yields a plannable, collision-free 60-drone show', async () => {
    const { TEMPLATES, templateTarget } = await import('@renderer/core/show')
    const opts = { box: { width: 160, height: 100, depth: 30 }, baseAltitude: 30 }
    const kfs = TEMPLATES.map((t) => {
      const target = templateTarget(t.id)
      const cap = maxDronesFor(target, 'fill', opts, DEFAULT_LIMITS.minSeparation)
      expect(cap).toBeGreaterThanOrEqual(60)
      return buildFormation(target, 60, 'fill', { ...opts, name: t.nameKo })
    })
    const m = evaluatePlan(planShow({ keyframes: kfs }))
    expect(m.violations).toEqual([])
  })
})
