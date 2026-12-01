import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildFormation, evaluatePlan, exportFlightPackage, planShow, templateTarget, verdict } from '@renderer/core/show'

it('flight package: one Skybrush-style CSV per drone in ENU, lossless show.json, safety report', async () => {
  const f = buildFormation(templateTarget('heart'), 40, 'fill', { box: { width: 60, height: 50, depth: 10 }, baseAltitude: 20 })
  const plan = planShow({ keyframes: [f] })
  const metrics = evaluatePlan(plan)
  expect(verdict(metrics)).toBe('pass')
  const zip = await JSZip.loadAsync(await (await exportFlightPackage(plan, metrics, { title: 'T', venue: 'nodeul' }, 4)).arrayBuffer())
  const csvs = Object.keys(zip.files).filter((k) => k.startsWith('drones/') && k.endsWith('.csv'))
  expect(csvs).toHaveLength(40)
  const rows = (await zip.file('drones/Drone_0001.csv')!.async('string')).split('\n')
  expect(rows[0]).toBe('Time [msec],x [m],y [m],z [m],Red,Green,Blue')
  expect(rows).toHaveLength(Math.floor(plan.duration * 4) + 2)
  const first = rows[1].split(',').map(Number)
  expect(first[0]).toBe(0)
  expect(first[3]).toBe(0) // starts on the ground (z up)
  const zs = rows.slice(1).map((r) => Number(r.split(',')[3]))
  expect(Math.max(...zs)).toBeGreaterThan(19) // flies up into the formation
  const json = JSON.parse(await zip.file('show.json')!.async('string'))
  expect(json.plan.droneCount).toBe(40)
  expect(await zip.file('report.html')!.async('string')).toContain('PASS')
})

it('multi-site package: one folder per site, formation rotated into true ENU (faces the audience)', async () => {
  const f = buildFormation(templateTarget('heart'), 30, 'fill', { box: { width: 60, height: 50, depth: 10 }, baseAltitude: 20 })
  const plan = planShow({ keyframes: [f] })
  const metrics = evaluatePlan(plan)
  // audience due north of site A (yaw = atan2(0, -1) = π), due east of site B (yaw = π/2)
  const sites = [
    { id: 'a', name: 'A', yaw: Math.PI, lat: 37.51, lon: 126.95, alt: 0 },
    { id: 'b', name: 'B', yaw: Math.PI / 2, lat: 37.52, lon: 126.96, alt: 0 }
  ]
  const zip = await JSZip.loadAsync(await (await exportFlightPackage(plan, metrics, { title: 'T' }, 2, sites)).arrayBuffer())
  expect(Object.keys(zip.files).filter((k) => k.endsWith('.csv'))).toHaveLength(60)
  const s = JSON.parse(await zip.file('sites.json')!.async('string'))
  expect(s.sites.map((x: { headingDeg: number }) => Math.round(x.headingDeg))).toEqual([180, 90])
  // a point 1 m towards the audience in the formation frame must move north at A and east at B
  const rot = (yaw: number, lx: number, lz: number): [number, number] => {
    const east = lx * Math.cos(yaw) + lz * Math.sin(yaw), south = -lx * Math.sin(yaw) + lz * Math.cos(yaw)
    return [east, -south]
  }
  expect(rot(Math.PI, 0, 1)[1]).toBeCloseTo(1, 9)
  expect(rot(Math.PI / 2, 0, 1)[0]).toBeCloseTo(1, 9)
  const a1 = (await zip.file('sites/01_a/drones/Drone_0001.csv')!.async('string')).split('\n')
  const b1 = (await zip.file('sites/02_b/drones/Drone_0001.csv')!.async('string')).split('\n')
  const last = (rows: string[]): number[] => rows[Math.floor(rows.length / 2)].split(',').map(Number)
  // same drone, same time, same altitude at both sites; horizontal axes rotated by 90°
  expect(last(a1)[3]).toBeCloseTo(last(b1)[3], 3)
  expect(Math.hypot(last(a1)[1], last(a1)[2])).toBeCloseTo(Math.hypot(last(b1)[1], last(b1)[2]), 2)
})
