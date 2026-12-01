// Shared Seoul far field (tools/venues/bake.py `bake_far`): the city beyond each venue's baked radius out to ~20 km.
//  - DEM mountain ring (북한산·도봉산·관악산·청계산·남한산성·인왕산/북악산 …) with a city-light carpet raster draped on it
//  - tall buildings (≥ 28 m) as instanced blocks sharing the venue facade shader
import * as THREE from 'three'
import { latLonToLocal } from './projection'
import { bytes, i16, venueUrl, type VenueGeometry } from './venueData'
import * as M from './materials'

interface FarFile {
  format: 'aerolume-far'
  version: number
  center: { lat: number; lon: number }
  half: number
  attribution: string
  raster: { file: string; n: number }
  dem: { n: number; h: string }
  buildings: {
    count: number
    unit: number
    x: string
    z: string
    w: string
    d: string
    rot: string
    h: string
    kind: string
  }
}

export interface FarField {
  center: { lat: number; lon: number }
  /** half size of the square (m) in the far frame (x east, z south around center) */
  half: number
  /** absolute elevation (m ASL), n×n, row = z north→south */
  dem: { n: number; h: Int16Array }
  /** R lit floor-area density, G major roads, B water 255 / forest 150 / park 80 */
  raster: THREE.Texture
  buildings: {
    count: number
    unit: number
    x: Int16Array
    z: Int16Array
    w: Uint8Array
    d: Uint8Array
    rot: Uint8Array
    h: Uint8Array
    kind: Uint8Array
  }
}

let farPromise: Promise<FarField> | null = null

/** loads far/seoul-far.json + its raster once (shared by every venue) */
export function loadFarField(): Promise<FarField> {
  farPromise ??= (async () => {
    const r = await fetch(venueUrl('far/seoul-far.json'))
    if (!r.ok) throw new Error(`far field: HTTP ${r.status}`)
    const f = (await r.json()) as FarFile
    const raster = await new THREE.TextureLoader().loadAsync(venueUrl(`far/${f.raster.file}`))
    raster.flipY = false // row 0 = north, like every other grid in the venue format
    raster.colorSpace = THREE.NoColorSpace
    raster.anisotropy = 8
    raster.needsUpdate = true
    const b = f.buildings
    return {
      center: f.center,
      half: f.half,
      dem: { n: f.dem.n, h: i16(f.dem.h) },
      raster,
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
  })().catch((e) => {
    farPromise = null
    throw e
  })
  return farPromise
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}

/**
 * Far field placed in a venue's local frame. Flat venues blend the DEM in from their radius outwards so the
 * river-level venue ground meets the far terrain without a step.
 */
export function buildFarObject(
  far: FarField,
  g: VenueGeometry,
  s: M.SharedUniforms,
  quality: 'low' | 'high'
): THREE.Group {
  const group = new THREE.Group()
  group.name = 'far-field'
  const [ox, , oz] = latLonToLocal(g.frame, far.center.lat, far.center.lon)
  const R = g.radius
  const H = far.half
  const n0 = far.dem.n
  const cell = (2 * H) / (n0 - 1)
  const flat = !g.terrain
  const height = (x: number, z: number): number => {
    const fx = Math.min(Math.max((x - ox + H) / cell, 0), n0 - 1.001)
    const fz = Math.min(Math.max((z - oz + H) / cell, 0), n0 - 1.001)
    const j = Math.floor(fx)
    const i = Math.floor(fz)
    const u = fx - j
    const w = fz - i
    const d = far.dem.h
    const e =
      (d[i * n0 + j] * (1 - u) + d[i * n0 + j + 1] * u) * (1 - w) +
      (d[(i + 1) * n0 + j] * (1 - u) + d[(i + 1) * n0 + j + 1] * u) * w -
      g.elevation0
    return flat ? e * smooth(R + 50, R + 1500, Math.hypot(x, z)) - 0.3 : e
  }

  // terrain grid (skips quads well inside the venue disc)
  const step = quality === 'high' ? 1 : 2
  const n = Math.floor((n0 - 1) / step) + 1
  const pos = new Float32Array(n * n * 3)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const k = (i * n + j) * 3
      const x = ox - H + j * step * cell
      const z = oz - H + i * step * cell
      pos[k] = x
      pos[k + 1] = height(x, z)
      pos[k + 2] = z
    }
  const idx: number[] = []
  const inner = (k: number): boolean => Math.hypot(pos[k * 3], pos[k * 3 + 2]) < R * 0.85
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j
      if (inner(a) && inner(a + 1) && inner(a + n) && inner(a + n + 1)) continue
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
    }
  const tg = new THREE.BufferGeometry()
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  tg.setIndex(idx)
  tg.computeVertexNormals()
  const terrain = new THREE.Mesh(
    tg,
    M.farGroundMaterial(s, far.raster, {
      half: H,
      farOrigin: new THREE.Vector2(ox, oz),
      innerR: R - 15
    })
  )
  terrain.name = 'far-terrain'
  group.add(terrain)

  // tall buildings beyond the venue radius as instanced blocks
  const B = far.buildings
  const minH = quality === 'high' ? 0 : 50
  const sel: number[] = []
  for (let i = 0; i < B.count; i++) {
    const x = B.x[i] * B.unit + ox
    const z = B.z[i] * B.unit + oz
    if (Math.hypot(x, z) > R + 40 && B.h[i] * B.unit >= minH) sel.push(i)
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  box.deleteAttribute('uv')
  box.setIndex(Array.from(box.getIndex()!.array).filter((_, i) => Math.floor(i / 6) !== 3)) // no bottom face (-y group)
  box.clearGroups()
  const inst = new THREE.InstancedMesh(box, M.buildingMaterial(s, true, true), sel.length)
  const info = new Float32Array(sel.length * 3)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const p = new THREE.Vector3()
  const sc = new THREE.Vector3()
  const lights: number[] = []
  sel.forEach((i, k) => {
    const x = B.x[i] * B.unit + ox
    const z = B.z[i] * B.unit + oz
    const h = B.h[i] * B.unit
    const y = height(x, z) - 1
    q.setFromAxisAngle(up, -(B.rot[i] / 256) * Math.PI)
    m.compose(p.set(x, y, z), q, sc.set(B.w[i], h + 1, B.d[i]))
    inst.setMatrixAt(k, m)
    info.set([(((i * 0.6180339887) % 1) + 1) % 1, B.kind[i], h], k * 3)
    if (h >= 90) lights.push(x, y + h + 1.5, z)
  })
  inst.geometry.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 3))
  inst.instanceMatrix.needsUpdate = true
  inst.computeBoundingSphere()
  inst.name = 'far-blocks'
  group.add(inst)

  // blinking obstacle lights on the far high-rises: the horizon twinkles red like the real skyline
  const lg = new THREE.BufferGeometry()
  const cnt = lights.length / 3
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3))
  lg.setAttribute(
    'aColor',
    new THREE.Float32BufferAttribute(new Array(cnt).fill([1.6, 0.06, 0.03]).flat(), 3)
  )
  lg.setAttribute('aSize', new THREE.Float32BufferAttribute(new Array(cnt).fill(5), 1))
  lg.setAttribute(
    'aBlink',
    new THREE.Float32BufferAttribute(
      Array.from({ length: cnt }, (_, i) => [0.6, (i * 0.37) % 1]).flat(),
      2
    )
  )
  const pts = new THREE.Points(lg, M.lightsMaterial(s))
  pts.name = 'far-lights'
  pts.renderOrder = 1
  group.add(pts)
  return group
}
