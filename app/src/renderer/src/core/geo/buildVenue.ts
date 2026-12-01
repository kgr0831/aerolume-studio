// Decoded venue data -> three.js night scene (a handful of draw calls: one per material).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { BuildingKind, groundHeight, type Landmark, type VenueGeometry } from './venueData'
import * as M from './materials'

export type VenueQuality = 'low' | 'high'

export interface VenueObject {
  /** venue-local frame (origin = venue lat/lon, y = 0 at venue datum) */
  group: THREE.Group
  /** shared uniforms (uGlow scales all city emissives) */
  uniforms: M.SharedUniforms
  /**
   * call every frame: seconds, pixels-per-metre-at-1m (drawingBufferHeight / (2 tan(fov/2))),
   * drawing-buffer size (sizes the river reflection target)
   */
  update(time: number, pxScale: number, buffer?: THREE.Vector2): void
  /** objects the river reflection may skip (far field, trees): add more with `heavy.push` */
  heavy: THREE.Object3D[]
  dispose(): void
}

type V3 = [number, number, number]

/** point-light sprites accumulated by every builder, drawn as one Points object (+ river reflections) */
class Lights {
  pos: number[] = []
  col: number[] = []
  size: number[] = []
  blink: number[] = []
  add(x: number, y: number, z: number, c: V3, size: number, hz = 0, phase = 0): void {
    this.pos.push(x, y, z)
    this.col.push(c[0], c[1], c[2])
    this.size.push(size)
    this.blink.push(hz, phase)
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.size, 1))
    g.setAttribute('aBlink', new THREE.Float32BufferAttribute(this.blink, 2))
    return g
  }
}

// light colours keep luminance <= ~0.5 (below Bloom): the halo is drawn by the sprite itself
const AVIATION: V3 = [1.6, 0.06, 0.03]
const SODIUM: V3 = [0.62, 0.31, 0.11]
const LED: V3 = [0.42, 0.44, 0.48]
const WARM: V3 = [0.6, 0.42, 0.22]
const BRIDGE_PALETTE: V3[] = [
  [0.62, 0.5, 0.33],
  [0.42, 0.47, 0.62],
  [0.24, 0.38, 0.75],
  [0.66, 0.38, 0.16]
]
const frac = (x: number): number => x - Math.floor(x)
const rnd = (i: number): number => frac(Math.sin(i * 127.1 + 311.7) * 43758.5453)
/** y-component of (b-a)x(c-a) for xz points: > 0 means the triangle faces up */
const upY = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number =>
  (bz - az) * (cx - ax) - (bx - ax) * (cz - az)

/** even-odd point-in-polygon on [x, z] points */
function inside(ring: THREE.Vector2[], x: number, z: number): boolean {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (a.y > z !== b.y > z && x < ((b.x - a.x) * (z - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}

// ---------------------------------------------------------------- buildings
function buildingsGeometry(g: VenueGeometry, lights: Lights): THREE.BufferGeometry {
  const B = g.buildings
  const xz = B.xz
  const NV = xz.length / 2
  const NX = NV * 5 + B.polys.length * 40 // + up to 2 rooftop boxes (20 vertices each) per building
  const pos = new Float32Array(NX * 3)
  const nor = new Float32Array(NX * 3)
  const uv = new Float32Array(NX * 2)
  const info = new Float32Array(NX * 3)
  const idx = new Uint32Array(NV * 12 + B.polys.length * 60) // walls 6/edge + roof <= 6/vertex (holes) + boxes
  let v = 0
  let ii = 0
  let seed = 0
  let kind = 0
  let height = 0
  const put = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    w: number
  ): number => {
    pos[v * 3] = x
    pos[v * 3 + 1] = y
    pos[v * 3 + 2] = z
    nor[v * 3] = nx
    nor[v * 3 + 1] = ny
    nor[v * 3 + 2] = nz
    uv[v * 2] = u
    uv[v * 2 + 1] = w
    info[v * 3] = seed
    info[v * 3 + 1] = kind
    info[v * 3 + 2] = height
    return v++
  }
  let ring = 0
  let vert = 0
  for (let p = 0; p < B.polys.length; p++) {
    const nRings = B.polys[p]
    height = B.height[p]
    kind = B.kind[p]
    seed = frac(p * 0.6180339887)
    const n0 = B.rings[ring]
    let ground = 0
    if (g.terrain) {
      ground = Infinity
      for (let k = 0; k < n0; k++)
        ground = Math.min(ground, groundHeight(g, xz[2 * (vert + k)], xz[2 * (vert + k) + 1]))
    }
    const partBase = B.base[p]
    const bottom = partBase > 0 ? ground + partBase : g.terrain ? ground - 3 : 0
    const top = ground + height
    const para = height >= 10 ? 1.1 : 0.5 // walls rise past the roof slab as a parapet (no windows there)
    let contour: THREE.Vector2[] = []
    const holes: THREE.Vector2[][] = []
    let vv = vert
    for (let r = 0; r < nRings; r++) {
      const n = B.rings[ring + r]
      let area = 0
      for (let k = 0; k < n; k++) {
        const a = vv + k
        const b = vv + ((k + 1) % n)
        area += xz[2 * a] * xz[2 * b + 1] - xz[2 * b] * xz[2 * a + 1]
      }
      const flip = area > 0 !== (r === 0) // outer ring CCW (x,z maths orientation), holes CW
      // OSM often maps a building twice (outline + building:part) with shared walls: push every ring out by a
      // per-building few cm (mitred) so coincident faces never z-fight into stripes
      const ox: number[] = []
      const oz: number[] = []
      for (let k = 0; k < n; k++) {
        const a = flip ? vv + ((n - k) % n) : vv + k
        ox.push(xz[2 * a])
        oz.push(xz[2 * a + 1])
      }
      const eps = 0.03 + 0.3 * rnd(p * 7.13) // spread wide: two duplicates rarely land within depth precision
      const nrm = ox.map((_, k) => {
        const k1 = (k + 1) % n
        const l = Math.hypot(ox[k1] - ox[k], oz[k1] - oz[k]) || 1e-6
        return [(oz[k1] - oz[k]) / l, -(ox[k1] - ox[k]) / l]
      })
      const px = ox.slice()
      const pz = oz.slice()
      for (let k = 0; k < n; k++) {
        const [ax, az] = nrm[(k - 1 + n) % n]
        const [bx, bz] = nrm[k]
        const mx = ax + bx
        const mz = az + bz
        const m = Math.max(mx * bx + mz * bz, 0.35) // 1 + cos(turn), clamped at sharp corners
        px[k] = ox[k] + (mx / m) * eps
        pz[k] = oz[k] + (mz / m) * eps
      }
      let u = 0
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n
        const x0 = px[k]
        const z0 = pz[k]
        const x1 = px[k1]
        const z1 = pz[k1]
        const len = Math.hypot(x1 - x0, z1 - z0) || 1e-6
        const [nx, nz] = nrm[k]
        const b0 = put(x0, bottom, z0, nx, 0, nz, u, bottom - ground)
        put(x1, bottom, z1, nx, 0, nz, u + len, bottom - ground)
        put(x1, top + para, z1, nx, 0, nz, u + len, height + para)
        put(x0, top + para, z0, nx, 0, nz, u, height + para)
        idx.set([b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2], ii)
        ii += 6
        u += len
      }
      const pts: THREE.Vector2[] = []
      for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(px[k], pz[k]))
      if (r === 0) contour = pts
      else holes.push(pts)
      vv += n
    }
    // roof
    const all = contour.concat(...holes)
    const rb = v
    for (const q of all) put(q.x, top + rnd(p * 7.13) * 0.15, q.y, 0, 1, 0, q.x, height) // offset: duplicate roofs too
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, holes)) {
      const up = upY(all[a].x, all[a].y, all[b].x, all[b].y, all[c].x, all[c].y) > 0
      idx.set(up ? [rb + a, rb + b, rb + c] : [rb + a, rb + c, rb + b], ii)
      ii += 3
    }
    // rooftop penthouses (lift machine rooms, stair towers, water tanks): one per core on slabs, one on towers
    if (height >= 18 && kind !== BuildingKind.Culture && kind !== BuildingKind.Heritage && contour.length >= 4) {
      let cx = 0
      let cz = 0
      for (const q of contour) {
        cx += q.x / contour.length
        cz += q.y / contour.length
      }
      let ax = 1
      let az = 0
      let best = 0
      for (let k = 0; k < contour.length; k++) {
        const a = contour[k]
        const b = contour[(k + 1) % contour.length]
        const l = a.distanceTo(b)
        if (l > best) [best, ax, az] = [l, (b.x - a.x) / l, (b.y - a.y) / l]
      }
      let L = 0
      let W = 0
      for (const q of contour) {
        L = Math.max(L, Math.abs((q.x - cx) * ax + (q.y - cz) * az))
        W = Math.max(W, Math.abs(-(q.x - cx) * az + (q.y - cz) * ax))
      }
      const bl = Math.min(Math.max(L * 0.32, 3.5), 11)
      const bw = Math.min(W * 0.9, 7)
      const bh = 3.2 + 1.6 * rnd(p)
      const k0 = kind
      const s0 = seed
      const h0 = height
      const offs = kind === BuildingKind.Apartment && L > 22 ? [-0.55, 0.55] : [0]
      for (const o of offs) {
        const bx = cx + ax * L * o
        const bz = cz + az * L * o
        if (bw < 3 || !inside(contour, bx, bz)) continue
        kind = BuildingKind.Dim
        seed = frac(s0 * 3.7 + o)
        height = height + bh
        const c = [
          [-bl, -bw],
          [bl, -bw],
          [bl, bw],
          [-bl, bw]
        ].map(([u, w]) => [bx + (ax * u - az * w) / 2, bz + (az * u + ax * w) / 2])
        let u = 0
        for (let e = 0; e < 4; e++) {
          const [x0, z0] = c[e]
          const [x1, z1] = c[(e + 1) % 4]
          const len = Math.hypot(x1 - x0, z1 - z0)
          const nx = (z1 - z0) / len
          const nz = -(x1 - x0) / len
          const q0 = put(x0, top, z0, nx, 0, nz, u, h0)
          put(x1, top, z1, nx, 0, nz, u + len, h0)
          put(x1, top + bh, z1, nx, 0, nz, u + len, height)
          put(x0, top + bh, z0, nx, 0, nz, u, height)
          idx.set([q0, q0 + 2, q0 + 1, q0, q0 + 3, q0 + 2], ii)
          ii += 6
          u += len
        }
        const r0 = v
        for (const [x, z] of c) put(x, top + bh, z, 0, 1, 0, x, height)
        idx.set([r0, r0 + 2, r0 + 1, r0, r0 + 3, r0 + 2], ii)
        ii += 6
        kind = k0
        seed = s0
        height = h0
      }
    }
    // aviation obstacle lights (KR: structures >= 60 m); flashing on the tall ones
    if (height >= 60) {
      let cx = 0
      let cz = 0
      for (const q of contour) {
        cx += q.x / contour.length
        cz += q.y / contour.length
      }
      const corners = new Set<THREE.Vector2>()
      for (const [sx, sz] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1]
      ])
        corners.add(
          contour.reduce((m, q) => (q.x * sx + q.y * sz > m.x * sx + m.y * sz ? q : m), contour[0])
        )
      const hz = height >= 90 ? 0.6 : 0
      for (const q of corners)
        lights.add(
          q.x * 0.97 + cx * 0.03,
          top + para + 0.6,
          q.y * 0.97 + cz * 0.03,
          AVIATION,
          2.4,
          hz,
          seed
        )
    }
    // 노들섬 복합문화공간 & other culture venues: string lights along the roof terraces
    if (kind === BuildingKind.Culture) {
      for (let k = 0; k < contour.length; k++) {
        const a = contour[k]
        const b = contour[(k + 1) % contour.length]
        const len = a.distanceTo(b)
        for (let s = 0; s < len; s += 3) {
          const t = s / len
          lights.add(a.x + (b.x - a.x) * t, top + 1.2, a.y + (b.y - a.y) * t, WARM, 0.9)
        }
      }
    }
    ring += nRings
    vert = vv
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, v * 3), 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, v * 2), 2))
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info.subarray(0, v * 3), 3))
  geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, ii), 1))
  return geo
}

// ---------------------------------------------------------------- near ground (landcover texture)
function landTexture(g: VenueGeometry): THREE.DataTexture {
  const { n, green, water } = g.landcover
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = green[i]
    data[i * 4 + 1] = water[i]
    data[i * 4 + 3] = 255
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat)
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

function groundGeometry(g: VenueGeometry): THREE.BufferGeometry {
  const R = g.radius
  const n = g.terrain ? g.terrain.n : 2
  const step = (2 * R) / (n - 1)
  const pos = new Float32Array(n * n * 3)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const k = i * n + j
      pos[k * 3] = -R + j * step
      pos[k * 3 + 1] = g.terrain ? g.terrain.h[k] : 0
      pos[k * 3 + 2] = -R + i * step
    }
  const idx: number[] = []
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

// ---------------------------------------------------------------- water
/** triangulated water polygons as [x, z] triangles with their surface height */
function waterTriangles(g: VenueGeometry): number[] {
  const W = g.water
  const out: number[] = []
  let ring = 0
  let vert = 0
  for (let p = 0; p < W.polys.length; p++) {
    const rings: THREE.Vector2[][] = []
    for (let r = 0; r < W.polys[p]; r++) {
      const pts: THREE.Vector2[] = []
      for (let k = 0; k < W.rings[ring + r]; k++)
        pts.push(new THREE.Vector2(W.xz[2 * (vert + k)], W.xz[2 * (vert + k) + 1]))
      vert += W.rings[ring + r]
      rings.push(pts)
    }
    ring += W.polys[p]
    if (!rings.length) continue
    let y = g.terrain ? Infinity : 0
    if (g.terrain) for (const q of rings[0]) y = Math.min(y, groundHeight(g, q.x, q.y) + 0.3)
    const all = rings.flat()
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
      const tri =
        upY(all[a].x, all[a].y, all[b].x, all[b].y, all[c].x, all[c].y) > 0 ? [a, b, c] : [a, c, b]
      for (const t of tri) out.push(all[t].x, y, all[t].y)
    }
  }
  return out
}

// ---------------------------------------------------------------- roads & bridge decks (ribbons) + street/bridge lights
class Ribbons {
  pos: number[] = []
  road: number[] = []
  idx: number[] = []
  /** polyline (flat xz array) at heights ys -> flat ribbon of the given width */
  add(
    xz: ArrayLike<number>,
    ys: ArrayLike<number>,
    width: number,
    cls: number,
    seed: number
  ): void {
    const n = ys.length
    let s = 0
    for (let k = 0; k < n; k++) {
      const kp = Math.max(k - 1, 0)
      const kn = Math.min(k + 1, n - 1)
      const tx = xz[2 * kn] - xz[2 * kp]
      const tz = xz[2 * kn + 1] - xz[2 * kp + 1]
      const tl = Math.hypot(tx, tz) || 1
      const nx = -tz / tl
      const nz = tx / tl
      if (k > 0) s += Math.hypot(xz[2 * k] - xz[2 * k - 2], xz[2 * k + 1] - xz[2 * k - 1])
      const x = xz[2 * k]
      const z = xz[2 * k + 1]
      const v = this.pos.length / 3
      this.pos.push(
        x + (nx * width) / 2,
        ys[k],
        z + (nz * width) / 2,
        x - (nx * width) / 2,
        ys[k],
        z - (nz * width) / 2
      )
      this.road.push(s, -1, cls, seed, s, 1, cls, seed)
      if (k > 0) this.idx.push(v - 2, v, v - 1, v - 1, v, v + 1) // (L0, L1, R0), (R0, L1, R1): faces up
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('aRoad', new THREE.Float32BufferAttribute(this.road, 4))
    g.setIndex(this.idx)
    return g
  }
}

const ROAD_WIDTH = [22, 15, 10, 7]

/** densify a polyline so no segment exceeds maxLen (terrain draping) */
function densify(xz: ArrayLike<number>, start: number, n: number, maxLen: number): number[] {
  const out: number[] = []
  for (let k = 0; k < n; k++) {
    const x = xz[2 * (start + k)]
    const z = xz[2 * (start + k) + 1]
    if (k > 0) {
      const px = out[out.length - 2]
      const pz = out[out.length - 1]
      const m = Math.ceil(Math.hypot(x - px, z - pz) / maxLen)
      for (let i = 1; i < m; i++) out.push(px + ((x - px) * i) / m, pz + ((z - pz) * i) / m)
    }
    out.push(x, z)
  }
  return out
}

/** points every `spacing` m along both edges of a polyline at height y+dy */
function edgeLights(
  lights: Lights,
  xz: ArrayLike<number>,
  ys: ArrayLike<number>,
  half: number,
  spacing: number,
  dy: number,
  color: (i: number) => V3,
  size: number
): void {
  let next = spacing / 2 // distance along the polyline of the next light pair
  let acc = 0
  let i = 0
  for (let k = 1; k < ys.length; k++) {
    const x0 = xz[2 * k - 2]
    const z0 = xz[2 * k - 1]
    const dx = xz[2 * k] - x0
    const dz = xz[2 * k + 1] - z0
    const len = Math.hypot(dx, dz)
    if (len < 1e-3) continue
    const nx = -dz / len
    const nz = dx / len
    for (; next <= acc + len; next += spacing, i++) {
      const t = (next - acc) / len
      const y = ys[k - 1] + (ys[k] - ys[k - 1]) * t + dy
      lights.add(x0 + dx * t + nx * half, y, z0 + dz * t + nz * half, color(i), size)
      lights.add(x0 + dx * t - nx * half, y, z0 + dz * t - nz * half, color(i), size)
    }
    acc += len
  }
}

function roadsAndBridges(
  g: VenueGeometry,
  lights: Lights
): { deck: THREE.BufferGeometry; body: THREE.BufferGeometry } {
  const rib = new Ribbons()
  const R = g.roads
  let start = 0
  for (let l = 0; l < R.lines.length; l++) {
    const n = R.lines[l]
    const cls = R.cls[l]
    const seed = rnd(l)
    const xz = g.terrain ? densify(R.xz, start, n, 20) : R.xz.subarray(start * 2, (start + n) * 2)
    const ys = new Float32Array(xz.length / 2)
    if (g.terrain)
      for (let k = 0; k < ys.length; k++) ys[k] = groundHeight(g, xz[2 * k], xz[2 * k + 1]) + 0.5
    rib.add(xz, ys, ROAD_WIDTH[cls] ?? 7, cls, seed)
    if (cls <= 2) {
      const c = cls === 0 || seed < 0.5 ? SODIUM : LED
      edgeLights(lights, xz, ys, (ROAD_WIDTH[cls] ?? 7) / 2 + 1, 32, 9, () => c, 1.8)
    }
    start += n
  }
  // bridges: deck ribbon with traffic, dark girders + piers, light strings along both edges, pier uplights
  const Bg = g.bridges
  const body: number[] = []
  const quad = (a: V3, b: V3, c: V3, d: V3): void => {
    body.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  start = 0
  for (let l = 0; l < Bg.lines.length; l++) {
    const n = Bg.lines[l]
    const xz = Bg.xz.subarray(start * 2, (start + n) * 2)
    const ys = Bg.y.subarray(start, start + n)
    const w = Bg.width[l]
    const rail = Bg.rail[l] === 1
    rib.add(xz, ys, w, rail ? 4 : 0, rnd(l + 1000))
    const pal = BRIDGE_PALETTE[l % BRIDGE_PALETTE.length]
    edgeLights(
      lights,
      xz,
      ys,
      w / 2,
      rail ? 18 : 6,
      1.2,
      () => (rail ? [0.3, 0.35, 0.5] : pal),
      rail ? 1.2 : 1.5
    )
    let sinceP = 0
    for (let k = 1; k < n; k++) {
      const x0 = xz[2 * k - 2]
      const z0 = xz[2 * k - 1]
      const x1 = xz[2 * k]
      const z1 = xz[2 * k + 1]
      const len = Math.hypot(x1 - x0, z1 - z0) || 1
      const ox = (-(z1 - z0) / len) * (w / 2)
      const oz = ((x1 - x0) / len) * (w / 2)
      const y0 = ys[k - 1]
      const y1 = ys[k]
      for (const sgn of [1, -1]) {
        quad(
          [x0 + ox * sgn, y0, z0 + oz * sgn],
          [x1 + ox * sgn, y1, z1 + oz * sgn],
          [x1 + ox * sgn, y1 - 2.4, z1 + oz * sgn],
          [x0 + ox * sgn, y0 - 2.4, z0 + oz * sgn]
        )
      }
      quad(
        [x0 - ox, y0 - 2.4, z0 - oz],
        [x1 - ox, y1 - 2.4, z1 - oz],
        [x1 + ox, y1 - 2.4, z1 + oz],
        [x0 + ox, y0 - 2.4, z0 + oz]
      )
      sinceP += len
      if (sinceP > 60 && y1 > 4) {
        sinceP = 0
        const px = (x1 - x0) / len
        const pz = (z1 - z0) / len
        const ground = groundHeight(g, x1, z1)
        for (const s of [0.6, -0.6]) {
          const cx = x1 + ox * s
          const cz = z1 + oz * s
          quad(
            [cx - px * 1.5, ground, cz - pz * 1.5],
            [cx + px * 1.5, ground, cz + pz * 1.5],
            [cx + px * 1.5, y1 - 2.4, cz + pz * 1.5],
            [cx - px * 1.5, y1 - 2.4, cz - pz * 1.5]
          )
          if (!rail) lights.add(cx, ground + 1.5, cz, WARM, 2.2) // pier uplight
        }
      }
    }
    start += n
  }
  const bodyGeo = new THREE.BufferGeometry()
  bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(body, 3))
  return { deck: rib.geometry(), body: bodyGeo }
}

// ---------------------------------------------------------------- trees (instanced canopies from the landcover mask)
/** capsule [x1, z1, x2, z2, radius] (a disc when both ends coincide) */
export type ClearZone = [number, number, number, number, number]
function inCapsule(x: number, z: number, [ax, az, bx, bz, r]: ClearZone): boolean {
  const dx = bx - ax
  const dz = bz - az
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
  return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < r * r
}

function buildTrees(g: VenueGeometry, cap: number, clear: ClearZone[]): THREE.InstancedMesh | null {
  const { n, size, trees } = g.landcover
  const cell = size / n
  let dense = 0
  let sparse = 0
  for (let i = 0; i < n * n; i++) {
    if (trees[i] > 200) dense++
    else if (trees[i] > 50) sparse++
  }
  const want = dense * 0.8 + sparse * 0.28
  if (!want) return null
  const k = Math.min(1, cap / want)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()
  const mats: number[] = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const t = trees[i * n + j]
      if (!t) continue
      const r = rnd(i * n + j)
      const isDense = t > 200
      if (r > (isDense ? 0.8 : 0.28) * k) continue
      const x = (j + 0.5) * cell - size / 2 + (rnd(i * 7 + j * 13) - 0.5) * cell
      const z = (i + 0.5) * cell - size / 2 + (rnd(i * 11 + j * 5) - 0.5) * cell
      if (clear.some((c) => inCapsule(x, z, c))) continue
      const h = isDense ? 8 + 6 * rnd(i + j * 3) : 5 + 4 * rnd(i + j * 3)
      const rad = isDense ? 3.2 + 2 * rnd(i * 3 + j) : 2.4 + 1.6 * rnd(i * 3 + j)
      m.compose(p.set(x, groundHeight(g, x, z) + h * 0.55, z), q, s.set(rad, h * 0.5, rad))
      mats.push(...m.elements)
    }
  // 20-triangle canopy with sphere normals: smooth shading at a fraction of the cost; clumps come from the shader
  const geo = new THREE.IcosahedronGeometry(1, 0)
  geo.deleteAttribute('uv')
  const pa = geo.getAttribute('position') as THREE.BufferAttribute
  const na = geo.getAttribute('normal') as THREE.BufferAttribute
  for (let i = 0; i < pa.count; i++) na.setXYZ(i, pa.getX(i), pa.getY(i), pa.getZ(i))
  const inst = new THREE.InstancedMesh(geo, M.treeMaterial(), mats.length / 16)
  inst.instanceMatrix.array.set(mats)
  inst.instanceMatrix.needsUpdate = true
  inst.computeBoundingSphere()
  return inst
}

// ---------------------------------------------------------------- procedural hero landmarks
type Level = { y: number; ring: Array<[number, number]> }

/** lofted walls between rings (CCW in x,z maths orientation, equal length) + flat top cap; building-shader attributes */
function loft(
  levels: Level[],
  height: number,
  kind: number,
  seed: number,
  base = levels[0].y
): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const info: number[] = []
  const idx: number[] = []
  const vtx = (p: THREE.Vector3, n: THREE.Vector3, u: number): void => {
    pos.push(p.x, p.y, p.z)
    nor.push(n.x, n.y, n.z)
    uv.push(u, p.y - base)
    info.push(seed, kind, height)
  }
  const A = new THREE.Vector3()
  const Bv = new THREE.Vector3()
  const C = new THREE.Vector3()
  const D = new THREE.Vector3()
  const N = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  for (let l = 0; l + 1 < levels.length; l++) {
    const lo = levels[l]
    const hi = levels[l + 1]
    const m = lo.ring.length
    let uLo = 0
    let uHi = 0
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m
      A.set(lo.ring[i][0], lo.y, lo.ring[i][1])
      Bv.set(lo.ring[j][0], lo.y, lo.ring[j][1])
      C.set(hi.ring[j][0], hi.y, hi.ring[j][1])
      D.set(hi.ring[i][0], hi.y, hi.ring[i][1])
      N.crossVectors(e1.subVectors(C, A), e2.subVectors(Bv, A)).normalize()
      const v = pos.length / 3
      const dLo = A.distanceTo(Bv)
      const dHi = D.distanceTo(C)
      vtx(A, N, uLo)
      vtx(Bv, N, uLo + dLo)
      vtx(C, N, uHi + dHi)
      vtx(D, N, uHi)
      idx.push(v, v + 2, v + 1, v, v + 3, v + 2)
      uLo += dLo
      uHi += dHi
    }
  }
  const top = levels[levels.length - 1]
  const c = top.ring.reduce(
    (s, p) => [s[0] + p[0] / top.ring.length, s[1] + p[1] / top.ring.length],
    [0, 0]
  )
  const up = new THREE.Vector3(0, 1, 0)
  const cv = pos.length / 3
  vtx(new THREE.Vector3(c[0], top.y, c[1]), up, 0)
  top.ring.forEach((p) => vtx(new THREE.Vector3(p[0], top.y, p[1]), up, 0))
  for (let i = 0; i < top.ring.length; i++)
    idx.push(cv, cv + 1 + ((i + 1) % top.ring.length), cv + 1 + i)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3))
  g.setIndex(idx)
  return g
}

const place = (L: Landmark, pts: Array<[number, number]>): Array<[number, number]> => {
  const c = Math.cos(L.rotY ?? 0)
  const s = Math.sin(L.rotY ?? 0)
  return pts.map(([x, z]) => [L.x! + x * c - z * s, L.z! + x * s + z * c])
}

function superellipse(r: number, m: number, p = 5): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let i = 0; i < m; i++) {
    const t = ((i + 0.5) / m) * Math.PI * 2
    const c = Math.cos(t)
    const s = Math.sin(t)
    out.push([Math.sign(c) * Math.abs(c) ** (2 / p) * r, Math.sign(s) * Math.abs(s) ** (2 / p) * r])
  }
  return out
}

const circle = (r: number, m: number): Array<[number, number]> =>
  Array.from({ length: m }, (_, i) => [
    Math.cos((i / m) * Math.PI * 2) * r,
    Math.sin((i / m) * Math.PI * 2) * r
  ])

const lineMesh = (seg: number[], mat: THREE.LineBasicMaterial): THREE.LineSegments => {
  const lg = new THREE.BufferGeometry()
  lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3))
  return new THREE.LineSegments(lg, mat)
}

function heroLandmark(
  L: Landmark,
  mat: THREE.Material,
  lights: Lights,
  lineMat: THREE.LineBasicMaterial
): THREE.Object3D[] {
  const out: THREE.Object3D[] = []
  const y0 = L.y
  if (L.type === 'lotteTower') {
    // 롯데월드타워 (555 m): tapering rounded square, a seam down the middle of each face, open diagrid crown 497-555 m
    const H = L.height ?? 555
    const roof = 497
    const half = (y: number): number => 35 * (1 - 0.56 * Math.pow(y / H, 1.35))
    const levels: Level[] = []
    for (let k = 0; k <= 48; k++) {
      const y = (k / 48) * roof
      levels.push({ y: y0 + y, ring: place(L, superellipse(half(y), 64, 4.5)) })
    }
    out.push(new THREE.Mesh(loft(levels, roof, BuildingKind.Sleek, 0.37), mat))
    const seg: number[] = []
    const ringAt = (y: number, m: number, k = 1): Array<[number, number]> =>
      place(L, superellipse(half(y) * k, m, 4.5))
    for (let k = 0; k < 14; k++) {
      // two staggered lattice layers taper to the tip
      const ya = roof + (k / 14) * (H - roof)
      const yb = roof + ((k + 1) / 14) * (H - roof)
      const shrink = (y: number): number => 1 - 0.75 * Math.pow((y - roof) / (H - roof), 1.6)
      const ra = ringAt(ya, 24, shrink(ya))
      const rb = ringAt(yb, 24, shrink(yb))
      for (let i = 0; i < 24; i++) {
        const j = (i + (k % 2 ? 1 : 23)) % 24
        seg.push(ra[i][0], y0 + ya, ra[i][1], rb[j][0], y0 + yb, rb[j][1])
        if (k % 2 === 0)
          seg.push(ra[i][0], y0 + ya, ra[i][1], ra[(i + 1) % 24][0], y0 + ya, ra[(i + 1) % 24][1])
      }
    }
    for (const t of [0, 0.25, 0.5, 0.75]) {
      // the seams: lit slits running down each face, brightest near the top
      for (let k = 0; k < 32; k++) {
        const ya = (k / 32) * roof
        const yb = ((k + 1) / 32) * roof
        const pt = (y: number): [number, number] =>
          place(L, [
            [
              Math.cos(t * Math.PI * 2) * (half(y) + 0.4),
              Math.sin(t * Math.PI * 2) * (half(y) + 0.4)
            ]
          ])[0]
        const a = pt(ya)
        const b = pt(yb)
        seg.push(a[0], y0 + ya, a[1], b[0], y0 + yb, b[1])
        if (k > 18 && k % 2 === 0) lights.add(a[0], y0 + ya, a[1], [0.4, 0.44, 0.5], 1.6)
      }
    }
    out.push(lineMesh(seg, lineMat))
    lights.add(L.x!, y0 + H + 1, L.z!, AVIATION, 4, 0.6, 0.1)
    lights.add(L.x!, y0 + roof + 25, L.z!, [0.38, 0.42, 0.5], 22) // lantern glow inside the crown
  } else if (L.type === 'tower63') {
    // 63빌딩 (249 m): gold glass, slim elongated plan narrowing toward the top, stepped crown + mast
    const H = L.height ?? 249
    const hex = (y: number, k = 1): Array<[number, number]> => {
      const l = ((74 - 32 * (y / H)) / 2) * k
      const d = 15 * Math.min(1, k + 0.1)
      return [
        [l, 0],
        [l - 9, d],
        [-(l - 9), d],
        [-l, 0],
        [-(l - 9), -d],
        [l - 9, -d]
      ]
    }
    const body = [0, H * 0.5, H * 0.92].map((y) => ({ y: y0 + y, ring: place(L, hex(y)) }))
    out.push(new THREE.Mesh(loft(body, H, BuildingKind.Gold, 0.63, y0), mat))
    const crown = [
      { y: y0 + H * 0.92, ring: place(L, hex(H * 0.92, 0.86)) },
      { y: y0 + H * 0.97, ring: place(L, hex(H * 0.97, 0.86)) }
    ]
    out.push(new THREE.Mesh(loft(crown, H, BuildingKind.Gold, 0.64, y0), mat))
    const mast = [0, 1, 2].map((k) => ({
      y: y0 + H * 0.97 + k * 7,
      ring: place(L, circle(1.2 - k * 0.4, 8))
    }))
    out.push(new THREE.Mesh(loft(mast, H + 14, BuildingKind.Dim, 0.1, y0), mat))
    lights.add(L.x!, y0 + H + 15, L.z!, AVIATION, 3.5, 0.6, 0.4)
  } else if (L.type === 'nSeoulTower') {
    // N서울타워 (236.7 m on the summit): podium, slim shaft, stacked observation drums, antenna mast
    const Ht = L.height ?? 236.7
    const podium = [
      { y: y0 - 2, ring: place(L, circle(17, 32)) },
      { y: y0 + 11, ring: place(L, circle(17, 32)) }
    ]
    out.push(new THREE.Mesh(loft(podium, 11, BuildingKind.Culture, 0.44, y0), mat))
    const prof: Array<[number, number]> = [
      [7.5, 11],
      [6, 20],
      [5, 60],
      [4.6, 118],
      [13, 122],
      [15.5, 126],
      [16, 131],
      [15.5, 136],
      [16, 140],
      [12, 146],
      [11, 152],
      [6.5, 155],
      [3.2, 162],
      [2.6, 185],
      [1.6, 205],
      [1.0, 225],
      [0.4, Ht]
    ]
    const levels = prof.map(([r, y]) => ({ y: y0 + y, ring: place(L, circle(r, 24)) }))
    out.push(new THREE.Mesh(loft(levels, Ht, BuildingKind.Floodlit, 0.21, y0), mat))
    for (const y of [126, 136])
      for (const [x, z] of place(L, circle(16.4, 24)))
        lights.add(x, y0 + y, z, [0.5, 0.42, 0.3], 1.4)
    lights.add(L.x!, y0 + Ht + 0.5, L.z!, AVIATION, 3.5, 0.6, 0.7)
    lights.add(L.x!, y0 + 160, L.z!, AVIATION, 2.5, 0, 0)
    lights.add(L.x!, y0 + 134, L.z!, [0.22, 0.18, 0.5], 46) // glow around the drum
  }
  return out
}

function archBridge(L: Landmark, lights: Lights): THREE.BufferGeometry {
  // 한강대교 남측 구간: repeated steel tied arches over each carriageway, braced between the twin ribs
  const [ax, az] = L.a!
  const [bx, bz] = L.b!
  const len = Math.hypot(bx - ax, bz - az)
  const n = L.count ?? 4
  const span = len / n
  const rise = Math.min(18, span * 0.22)
  const dx = (bx - ax) / len
  const dz = (bz - az) / len
  const half = (L.width ?? 16) / 2
  const parts: THREE.BufferGeometry[] = []
  const strut = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const d = new THREE.Vector3().subVectors(b, a)
    const g = new THREE.CylinderGeometry(r, r, d.length(), 4, 1, true)
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())
    )
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
    parts.push(g)
  }
  const rib = (i: number, s: number, side: number): THREE.Vector3 => {
    const d = (i + s) * span
    return new THREE.Vector3(
      ax + dx * d - dz * half * side,
      L.y + rise * 4 * s * (1 - s),
      az + dz * d + dx * half * side
    )
  }
  for (let i = 0; i < n; i++) {
    for (const side of [1, -1]) {
      const pts: THREE.Vector3[] = []
      for (let k = 0; k <= 16; k++) {
        const p = rib(i, k / 16, side)
        pts.push(p)
        if (k % 2 === 0) lights.add(p.x, p.y + 0.9, p.z, [0.6, 0.5, 0.36], 1.4)
        if (k > 0 && k < 16 && k % 2 === 0) strut(new THREE.Vector3(p.x, L.y, p.z), p, 0.14) // hangers
      }
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.75, 5, false))
    }
    for (const s of [0.3, 0.42, 0.5, 0.58, 0.7]) strut(rib(i, s, 1), rib(i, s, -1), 0.3) // top bracing
  }
  const flat = parts.map((t) => t.deleteAttribute('uv').deleteAttribute('normal').toNonIndexed())
  const g = mergeGeometries(flat)
  parts.concat(flat).forEach((t) => t.dispose())
  return g ?? new THREE.BufferGeometry()
}

function fountain(L: Landmark, s: M.SharedUniforms): THREE.Points {
  const [ax, az] = L.a!
  const [bx, bz] = L.b!
  const len = Math.hypot(bx - ax, bz - az)
  const dx = (bx - ax) / len
  const dz = (bz - az) / len
  const half = (L.width ?? 25) / 2
  const pos: number[] = []
  const jet: number[] = []
  let k = 0
  for (let d = 3; d < len - 3; d += 4, k++) {
    for (const side of [1, -1]) {
      const ox = -dz * side
      const oz = dx * side
      for (let j = 0; j < 20; j++) {
        pos.push(ax + dx * d + ox * half, L.y, az + dz * d + oz * half)
        jet.push(ox, oz, j / 20 + rnd(k * 32 + j) * 0.02, (d / len) * 0.8)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aJet', new THREE.Float32BufferAttribute(jet, 4))
  const p = new THREE.Points(g, M.fountainMaterial(s, L.y))
  p.frustumCulled = false
  return p
}

// ---------------------------------------------------------------- assembly
export interface BuildOptions {
  /** night sky dome (default true) */
  sky?: boolean
  /** 'high' (default): planar river reflections, trees, full far-field density */
  quality?: VenueQuality
  /** keep these capsules free of trees: audience viewpoints with their sight line to the show, launch pads */
  clear?: ClearZone[]
}

export function buildVenueObject(g: VenueGeometry, opts: BuildOptions = {}): VenueObject {
  const quality = opts.quality ?? 'high'
  const shared: M.SharedUniforms = {
    uTime: { value: 0 },
    uScale: { value: 800 },
    uGlow: { value: 1 }
  }
  const group = new THREE.Group()
  group.name = `venue:${g.id}`
  const lights = new Lights()
  const land = landTexture(g)
  const textures: THREE.Texture[] = [land]
  const heavy: THREE.Object3D[] = []
  const add = (o: THREE.Object3D, name: string, order = 0): void => {
    o.name = name
    o.renderOrder = order
    group.add(o)
  }

  if (opts.sky !== false) {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), M.skyMaterial(shared))
    ;(sky.material as THREE.Material).side = THREE.BackSide
    sky.frustumCulled = false
    add(sky, 'sky', -1000)
  }
  add(new THREE.Mesh(groundGeometry(g), M.groundMaterial(shared, land, g.radius)), 'ground')

  // river: planar reflection of the whole scene (incl. drones) on 'high', shader-only on 'low' / hill venues
  let reflector: Reflector | null = null
  const wt = waterTriangles(g)
  if (quality === 'high' && !g.terrain && wt.length) {
    // Reflector expects its plane in local XY (normal +z): store (x, -z, y) and rotate -90° about x
    const xy = new Float32Array(wt.length)
    for (let i = 0; i < wt.length; i += 3) {
      xy[i] = wt[i]
      xy[i + 1] = -wt[i + 2]
      xy[i + 2] = 0
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(xy, 3))
    reflector = new Reflector(geo, {
      textureWidth: 1024,
      textureHeight: 512,
      clipBias: 0.002,
      shader: M.reflectiveWaterShader
    })
    reflector.rotation.x = -Math.PI / 2
    ;(reflector.material as THREE.ShaderMaterial).fog = true
    const refl = reflector
    const render = refl.onBeforeRender
    refl.onBeforeRender = function (renderer, scene, camera, geometry, material, grp) {
      const hidden = heavy.filter((o) => o.visible)
      hidden.forEach((o) => (o.visible = false)) // the far field / trees barely show in the river: skip them
      render.call(this, renderer, scene, camera, geometry, material, grp)
      hidden.forEach((o) => (o.visible = true))
    }
    add(refl, 'water')
  } else {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(wt, 3))
    add(new THREE.Mesh(geo, M.waterMaterial(shared)), 'water')
  }

  const bmat = M.buildingMaterial(shared)
  add(new THREE.Mesh(buildingsGeometry(g, lights), bmat), 'buildings')
  const { deck, body } = roadsAndBridges(g, lights)
  add(new THREE.Mesh(deck, M.roadMaterial(shared)), 'roads')
  add(
    new THREE.Mesh(body, new THREE.MeshBasicMaterial({ color: 0x0c0e14, side: THREE.DoubleSide })),
    'bridge-structure'
  )

  const trees = buildTrees(g, quality === 'high' ? 20000 : 5000, opts.clear ?? [])
  if (trees) {
    add(trees, 'trees')
    heavy.push(trees)
  }

  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.5, 0.55, 0.65) })
  const archMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.48, 0.32) })
  const farMat = M.buildingMaterial(shared, false)
  const farLines = new THREE.LineBasicMaterial({
    color: new THREE.Color(0.5, 0.55, 0.65),
    fog: false
  })
  for (const L of g.landmarks) {
    if (L.type === 'archBridge') add(new THREE.Mesh(archBridge(L, lights), archMat), 'arch-bridge')
    else if (L.type === 'rainbowFountain') add(fountain(L, shared), 'rainbow-fountain', 2)
    else if (L.type === 'loft' && L.levels) {
      const lv = L.levels.map((l) => ({ y: L.y + l.y, ring: l.ring }))
      add(
        new THREE.Mesh(loft(lv, L.height ?? 30, L.kind ?? BuildingKind.Panel, 0.5, L.y), bmat),
        'loft'
      )
    } else heroLandmark(L, bmat, lights, lineMat).forEach((o) => add(o, L.type))
  }
  for (const L of g.far) {
    if (L.type === 'lotteTower' || L.type === 'tower63' || L.type === 'nSeoulTower')
      heroLandmark(L, farMat, lights, farLines).forEach((o) => add(o, `far-${L.type}`)) // iconic: kept out of the haze
  }

  const lg = lights.geometry()
  add(new THREE.Points(lg, M.lightsMaterial(shared)), 'lights', 1)
  if (!reflector && g.terrain === null) {
    const refl = new THREE.Points(lg, M.lightReflectionMaterial(shared, land, g.radius, 0))
    refl.frustumCulled = false
    add(refl, 'light-reflections', 1)
  }

  return {
    group,
    uniforms: shared,
    heavy,
    update(time, pxScale, buffer) {
      shared.uTime.value = time
      shared.uScale.value = pxScale
      if (reflector) {
        ;(reflector.material as THREE.ShaderMaterial).uniforms.uTime.value = time
        if (buffer) {
          const rt = reflector.getRenderTarget()
          const w = Math.max(256, Math.round(buffer.x * 0.7)) // sharp enough for drone pixels; ripples blur the rest
          const h = Math.max(256, Math.round(buffer.y * 0.7))
          if (rt.width !== w || rt.height !== h) rt.setSize(w, h)
        }
      }
    },
    dispose() {
      const mats = new Set<THREE.Material>()
      group.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        ;(Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x && mats.add(x))
      })
      mats.forEach((m) => m.dispose())
      textures.forEach((t) => t.dispose())
      reflector?.dispose()
    }
  }
}
