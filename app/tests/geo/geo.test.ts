import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { Venue } from '@shared/types'
import { geoFrame, haversine, latLonToLocal, localToLatLon } from '@renderer/core/geo/projection'
import { decodeVenueFile, groundHeight, type VenueFile } from '@renderer/core/geo/venueData'

const DIR = resolve(__dirname, '../../src/renderer/public/venues')
const index: Venue[] = JSON.parse(readFileSync(resolve(DIR, 'index.json'), 'utf-8'))
const file = (id: string): VenueFile =>
  JSON.parse(readFileSync(resolve(DIR, `${id}.json`), 'utf-8'))

describe('projection', () => {
  const f = geoFrame(37.5176, 126.9583)

  it('round-trips lat/lon <-> local', () => {
    const p = latLonToLocal(f, 37.5312, 126.9421, 42)
    const q = localToLatLon(f, p)
    expect(q.lat).toBeCloseTo(37.5312, 9)
    expect(q.lon).toBeCloseTo(126.9421, 9)
    expect(q.alt).toBe(42)
  })

  it('matches the standard WGS84 degree-length series (independent formula)', () => {
    const p = (37.5 * Math.PI) / 180
    const latDeg =
      111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p)
    const lonDeg = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p)
    const g = geoFrame(37.5, 127)
    expect(Math.abs(g.kz - latDeg) / latDeg).toBeLessThan(1e-4)
    expect(Math.abs(g.kx - lonDeg) / lonDeg).toBeLessThan(1e-4)
  })

  it('is x east, z south, and within 0.5% of a spherical haversine at 3 km', () => {
    const [xe, , ze] = latLonToLocal(f, 37.5176, 126.99)
    expect(xe).toBeGreaterThan(2700)
    expect(Math.abs(ze)).toBeLessThan(1e-6)
    const [xn, , zn] = latLonToLocal(f, 37.54, 126.9583)
    expect(zn).toBeLessThan(-2400) // north = -z
    expect(Math.abs(xn)).toBeLessThan(1e-6)
    for (const [lat, lon] of [
      [37.54, 126.98],
      [37.5, 126.94],
      [37.5176, 126.99]
    ]) {
      const [x, , z] = latLonToLocal(f, lat, lon)
      const d = haversine(37.5176, 126.9583, lat, lon)
      expect(Math.abs(Math.hypot(x, z) - d) / d).toBeLessThan(5e-3) // sphere vs ellipsoid
    }
  })
})

describe('baked venues', () => {
  it('index lists the venues with sane metadata', () => {
    expect(index.map((v) => v.id)).toEqual(
      expect.arrayContaining(['nodeul', 'yeouido', 'jamsil', 'banpo', 'namsan'])
    )
    for (const v of index) {
      expect(v.viewpoints.length).toBeGreaterThanOrEqual(3)
      expect(v.airspace.some((a) => a.kind === 'P' && a.note.includes('drone.onestop.go.kr'))).toBe(
        true
      )
      expect(v.showBox).toEqual({ width: 300, height: 150, depth: 60 })
    }
  })

  it('python and TS projections agree (viewpoint baked from lat/lon)', () => {
    const v = index.find((x) => x.id === 'jamsil')!
    const vp = v.viewpoints.find((x) => x.id === 'tower-sky')!
    const [x, , z] = latLonToLocal(geoFrame(v.lat, v.lon), 37.51253, 127.1025)
    expect(Math.abs(vp.position[0] - x)).toBeLessThan(0.11)
    expect(Math.abs(vp.position[2] - z)).toBeLessThan(0.11)
  })

  for (const v of index) {
    it(`${v.id}: decodes consistently, under 6 MB`, () => {
      const raw = readFileSync(resolve(DIR, v.geometry))
      expect(raw.length).toBeLessThan(6e6)
      const g = decodeVenueFile(JSON.parse(raw.toString('utf-8')))
      const b = g.buildings
      expect(b.polys.reduce((s, n) => s + n, 0)).toBe(b.rings.length)
      expect(b.rings.reduce((s, n) => s + n, 0) * 2).toBe(b.xz.length)
      expect(b.height.length).toBe(b.polys.length)
      expect(b.base.length).toBe(b.polys.length)
      expect(b.height.every((h, i) => h > b.base[i])).toBe(true) // building:part bases sit below their tops
      expect(g.landcover.trees.length).toBe(g.landcover.n ** 2)
      expect(g.roads.lines.reduce((s, n) => s + n, 0) * 2).toBe(g.roads.xz.length)
      expect(g.bridges.y.length * 2).toBe(g.bridges.xz.length)
      let max = 0
      for (let i = 0; i < b.xz.length; i++) max = Math.max(max, Math.abs(b.xz[i]))
      expect(max).toBeLessThan(g.radius * 1.2)
      expect(g.attribution).toContain('OpenStreetMap')
    })
  }

  it('river shows start over water (landcover water mask at showOrigin)', () => {
    for (const id of ['nodeul', 'yeouido', 'banpo', 'jamsil']) {
      const v = index.find((x) => x.id === id)!
      const g = decodeVenueFile(file(id))
      const { n, size, water } = g.landcover
      const j = Math.floor(((v.showOrigin[0] + size / 2) / size) * n)
      const i = Math.floor(((v.showOrigin[2] + size / 2) / size) * n)
      expect(water[i * n + j], id).toBe(255)
    }
  })

  it('hero landmarks are present', () => {
    expect(file('nodeul').landmarks.filter((l) => l.type === 'archBridge').length).toBeGreaterThan(
      0
    )
    expect(file('jamsil').landmarks.some((l) => l.type === 'lotteTower')).toBe(true)
    expect(file('yeouido').landmarks.some((l) => l.type === 'tower63')).toBe(true)
    expect(file('banpo').landmarks.some((l) => l.type === 'rainbowFountain')).toBe(true)
    const ns = decodeVenueFile(file('namsan'))
    const tower = ns.landmarks.find((l) => l.type === 'nSeoulTower')!
    // tower stands near the summit: ground there is well above the city at the venue edge
    expect(tower.y).toBeGreaterThan(groundHeight(ns, 2000, 0) + 150)
  })
})

describe('three.js build', () => {
  it('builds every venue scene graph (merged meshes, lights, landmarks)', async () => {
    const { buildVenueObject } = await import('@renderer/core/geo/buildVenue')
    for (const v of index) {
      const t0 = performance.now()
      const obj = buildVenueObject(decodeVenueFile(file(v.id)))
      const ms = performance.now() - t0
      const names = obj.group.children.map((c) => c.name)
      expect(names, v.id).toEqual(
        expect.arrayContaining(['sky', 'ground', 'water', 'buildings', 'roads', 'lights'])
      )
      const b = obj.group.getObjectByName('buildings') as import('three').Mesh
      expect(b.geometry.getAttribute('position').count).toBeGreaterThan(1000)
      expect(Number.isFinite(b.geometry.getAttribute('position').array[0])).toBe(true)
      expect(obj.group.children.length, v.id).toBeLessThan(40) // a handful of draw calls, not one per building
      expect(ms, `${v.id} build ${ms.toFixed(0)} ms`).toBeLessThan(5000)
      obj.dispose()
    }
  })
})

describe('Seoul far field', () => {
  const far = JSON.parse(readFileSync(resolve(DIR, 'far/seoul-far.json'), 'utf-8'))

  it('covers ~20 km around every venue and stays small', () => {
    expect(
      readFileSync(resolve(DIR, 'far/seoul-far.json')).length +
        readFileSync(resolve(DIR, 'far/seoul-far.webp')).length
    ).toBeLessThan(8e6)
    for (const v of index) {
      const [x, , z] = latLonToLocal(geoFrame(far.center.lat, far.center.lon), v.lat, v.lon)
      expect(far.half - Math.max(Math.abs(x), Math.abs(z)), v.id).toBeGreaterThan(18000)
    }
  })

  it('builds terrain + instanced blocks in a venue frame (DEM has the mountains)', async () => {
    const { buildFarObject } = await import('@renderer/core/geo/farField')
    const { bytes, i16 } = await import('@renderer/core/geo/venueData')
    const b = far.buildings
    const ff = {
      center: far.center,
      half: far.half,
      dem: { n: far.dem.n, h: i16(far.dem.h) },
      raster: new THREE.DataTexture(new Uint8Array(4), 1, 1),
      buildings: {
        count: b.count,
        unit: b.unit,
        x: i16(b.x),
        z: i16(b.z),
        w: bytes(b.w),
        d: bytes(b.d),
        rot: bytes(b.rot),
        h: bytes(b.h),
        kind: bytes(b.kind)
      }
    }
    expect(ff.dem.h.reduce((m, v) => Math.max(m, v), 0)).toBeGreaterThan(600) // 북한산 836 m / 관악산 632 m
    const g = decodeVenueFile(file('nodeul'))
    const u = { uTime: { value: 0 }, uScale: { value: 1 }, uGlow: { value: 1 } }
    const high = buildFarObject(ff, g, u, 'high')
    const low = buildFarObject(ff, g, u, 'low')
    const blocks = (o: THREE.Object3D): number =>
      (o.getObjectByName('far-blocks') as THREE.InstancedMesh).count
    expect(blocks(high)).toBeGreaterThan(20000)
    expect(blocks(low)).toBeLessThan(blocks(high))
    expect(high.getObjectByName('far-terrain')).toBeTruthy()
  })
})
