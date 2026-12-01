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
