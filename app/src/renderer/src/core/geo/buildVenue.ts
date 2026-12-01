// Decoded venue data -> three.js night scene (a handful of draw calls: one per material).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BuildingKind, groundHeight, type Landmark, type VenueGeometry } from './venueData'
import * as M from './materials'

export interface VenueObject {
  /** venue-local frame (origin = venue lat/lon, y = 0 at venue datum) */
  group: THREE.Group
  /** call every frame: seconds, pixels-per-metre-at-1m (drawingBufferHeight / (2 tan(fov/2))) */
  update(time: number, pxScale: number): void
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

const AVIATION: V3 = [3.2, 0.12, 0.05]
const SODIUM: V3 = [1.25, 0.62, 0.22]
const LED: V3 = [0.95, 0.98, 1.05]
const BRIDGE_PALETTE: V3[] = [
  [1.3, 1.05, 0.7],
  [0.9, 1.0, 1.3],
  [0.5, 0.8, 1.6],
  [1.4, 0.8, 0.35]
]
const frac = (x: number): number => x - Math.floor(x)
const rnd = (i: number): number => frac(Math.sin(i * 127.1 + 311.7) * 43758.5453)
/** y-component of (b-a)x(c-a) for xz points: > 0 means the triangle faces up */
const upY = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number =>
  (bz - az) * (cx - ax) - (bx - ax) * (cz - az)

// ---------------------------------------------------------------- buildings
function buildingsGeometry(g: VenueGeometry, lights: Lights): THREE.BufferGeometry {
  const B = g.buildings
  const xz = B.xz
  const NV = xz.length / 2
  const pos = new Float32Array(NV * 5 * 3)
  const nor = new Float32Array(NV * 5 * 3)
  const uv = new Float32Array(NV * 5 * 2)
  const info = new Float32Array(NV * 5 * 3)
  const idx = new Uint32Array(NV * 12) // walls 6/edge + roof <= 6/vertex (holes)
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
    let base = 0
    if (g.terrain) {
      base = Infinity
      for (let k = 0; k < n0; k++)
        base = Math.min(base, groundHeight(g, xz[2 * (vert + k)], xz[2 * (vert + k) + 1]))
    }
    const bottom = g.terrain ? base - 3 : 0
    const top = base + height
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
      let u = 0
      for (let k = 0; k < n; k++) {
        const a = flip ? vv + ((n - k) % n) : vv + k
        const b = flip ? vv + ((n - k - 1 + n) % n) : vv + ((k + 1) % n)
        const x0 = xz[2 * a]
        const z0 = xz[2 * a + 1]
        const x1 = xz[2 * b]
        const z1 = xz[2 * b + 1]
        const len = Math.hypot(x1 - x0, z1 - z0) || 1e-6
        const nx = (z1 - z0) / len
        const nz = -(x1 - x0) / len
        const b0 = put(x0, bottom, z0, nx, 0, nz, u, bottom - base)
        put(x1, bottom, z1, nx, 0, nz, u + len, bottom - base)
        put(x1, top, z1, nx, 0, nz, u + len, height)
        put(x0, top, z0, nx, 0, nz, u, height)
        idx.set([b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2], ii)
        ii += 6
        u += len
      }
      const pts: THREE.Vector2[] = []
      for (let k = 0; k < n; k++)
        pts.push(new THREE.Vector2(xz[2 * (vv + k)], xz[2 * (vv + k) + 1]))
      if (r === 0) contour = pts
      else holes.push(pts)
      vv += n
    }
    // roof
    const all = contour.concat(...holes)
    const rb = v
    for (const q of all) put(q.x, top, q.y, 0, 1, 0, q.x, height)
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, holes)) {
      const up = upY(all[a].x, all[a].y, all[b].x, all[b].y, all[c].x, all[c].y) > 0
      idx.set(up ? [rb + a, rb + b, rb + c] : [rb + a, rb + c, rb + b], ii)
      ii += 3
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
          top + 0.6,
          q.y * 0.97 + cz * 0.03,
          AVIATION,
          2.4,
          hz,
          seed
        )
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

// ---------------------------------------------------------------- ground (landcover texture) + far ring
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
  // far city ring beyond the baked square, at the mean edge height
  let edge = 0
  if (g.terrain) {
    for (let k = 0; k < n; k++) edge += (g.terrain.h[k] + g.terrain.h[(n - 1) * n + k]) / (2 * n)
  }
  const ring = new THREE.RingGeometry(R * Math.SQRT2, 16000, 96, 1)
    .rotateX(-Math.PI / 2)
    .translate(0, edge - 0.5, 0)
  ring.deleteAttribute('uv')
  geo.deleteAttribute('uv')
  const merged = mergeGeometries([geo, ring])
  geo.dispose()
  ring.dispose()
  return merged ?? new THREE.BufferGeometry()
}

// ---------------------------------------------------------------- water
function waterGeometry(g: VenueGeometry): THREE.BufferGeometry {
  const W = g.water
  const pos: number[] = []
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
      for (const t of tri) pos.push(all[t].x, y, all[t].y)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return geo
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
  // bridges: deck ribbon with traffic, dark girders + piers, light strings along both edges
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
      () => (rail ? [0.6, 0.7, 1.0] : pal),
      rail ? 1.2 : 1.6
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
        }
      }
    }
    start += n
  }
  const bodyGeo = new THREE.BufferGeometry()
  bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(body, 3))
  return { deck: rib.geometry(), body: bodyGeo }
}

// ---------------------------------------------------------------- procedural hero landmarks
type Level = { y: number; ring: Array<[number, number]> }

/** lofted walls between rings (CCW in x,z maths orientation, equal length) + flat top cap; building-shader attributes */
function loft(levels: Level[], height: number, kind: number, seed: number): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const info: number[] = []
  const idx: number[] = []
  const base = levels[0].y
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

function heroLandmark(
  L: Landmark,
  mat: THREE.Material,
  lights: Lights,
  lineMat: THREE.LineBasicMaterial
): THREE.Object3D[] {
  const out: THREE.Object3D[] = []
  const y0 = L.y
  if (L.type === 'lotteTower') {
    // 롯데월드타워: tapering rounded square (69 m base), 4 seams, open diagrid crown 497-555 m
    const H = L.height ?? 555
    const roof = 497
    const half = (y: number): number => 34.5 * (1 - 0.58 * Math.pow(y / H, 1.4))
    const levels: Level[] = []
    for (let k = 0; k <= 36; k++) {
      const y = (k / 36) * roof
      levels.push({ y: y0 + y, ring: place(L, superellipse(half(y), 48)) })
    }
    out.push(new THREE.Mesh(loft(levels, roof, BuildingKind.Sleek, 0.37), mat))
    const seg: number[] = []
    for (let k = 0; k < 12; k++) {
      const ya = roof + (k / 12) * (H - roof)
      const yb = roof + ((k + 1) / 12) * (H - roof)
      const ra = place(L, superellipse(half(ya), 16))
      const rb = place(L, superellipse(half(yb) * (k === 11 ? 0.2 : 1), 16))
      for (let i = 0; i < 16; i++) {
        const j = (i + (k % 2 ? 1 : 15)) % 16 // diagrid
        seg.push(ra[i][0], y0 + ya, ra[i][1], rb[j][0], y0 + yb, rb[j][1])
        seg.push(ra[i][0], y0 + ya, ra[i][1], ra[(i + 1) % 16][0], y0 + ya, ra[(i + 1) % 16][1])
      }
    }
    for (const t of [0, 0.25, 0.5, 0.75]) {
      for (let k = 0; k < 24; k++) {
        const ya = (k / 24) * roof
        const yb = ((k + 1) / 24) * roof
        const a = place(L, [
          [
            Math.cos(t * Math.PI * 2) * (half(ya) + 0.4),
            Math.sin(t * Math.PI * 2) * (half(ya) + 0.4)
          ] as [number, number]
        ])[0]
        const b = place(L, [
          [
            Math.cos(t * Math.PI * 2) * (half(yb) + 0.4),
            Math.sin(t * Math.PI * 2) * (half(yb) + 0.4)
          ] as [number, number]
        ])[0]
        seg.push(a[0], y0 + ya, a[1], b[0], y0 + yb, b[1])
      }
    }
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3))
    out.push(new THREE.LineSegments(lg, lineMat))
    lights.add(L.x!, y0 + H + 1, L.z!, AVIATION, 7, 0.6, 0.1)
    lights.add(L.x!, y0 + roof + 30, L.z!, [0.8, 0.9, 1.2], 20) // lantern glow inside the crown
  } else if (L.type === 'tower63') {
    // 63빌딩: gold glass, elongated hexagon plan that narrows toward the top
    const H = L.height ?? 249
    const hex = (y: number): Array<[number, number]> => {
      const l = (74 - 34 * (y / H)) / 2
      const d = 15
      return [
        [l, 0],
        [l - 9, d],
        [-(l - 9), d],
        [-l, 0],
        [-(l - 9), -d],
        [l - 9, -d]
      ]
    }
    const levels = [0, H * 0.5, H].map((y) => ({ y: y0 + y, ring: place(L, hex(y)) }))
    out.push(new THREE.Mesh(loft(levels, H, BuildingKind.Gold, 0.63), mat))
    lights.add(L.x!, y0 + H + 1, L.z!, AVIATION, 6, 0.6, 0.4)
  } else if (L.type === 'nSeoulTower') {
    // N서울타워: lathe profile, observation drum at ~124-146 m, antenna mast to 236.7 m
    const prof: Array<[number, number]> = [
      [7.5, 0],
      [6, 10],
      [5, 60],
      [4.6, 118],
      [14, 124],
      [16, 130],
      [16, 140],
      [12, 146],
      [11, 152],
      [5, 156],
      [3, 165],
      [2.2, 195],
      [1.0, 225],
      [0.4, L.height ?? 236.7]
    ]
    const levels = prof.map(([r, y]) => ({ y: y0 + y, ring: place(L, circle(r, 20)) }))
    out.push(new THREE.Mesh(loft(levels, L.height ?? 236.7, BuildingKind.Floodlit, 0.21), mat))
    lights.add(L.x!, y0 + (L.height ?? 236.7) + 0.5, L.z!, AVIATION, 6, 0.6, 0.7)
    lights.add(L.x!, y0 + 135, L.z!, [0.6, 0.5, 1.6], 60) // glow around the drum
  }
  return out
}

function archBridge(L: Landmark, lights: Lights): THREE.BufferGeometry {
  // 한강대교 남측 구간: repeated steel tied arches over both carriageways
  const [ax, az] = L.a!
  const [bx, bz] = L.b!
  const len = Math.hypot(bx - ax, bz - az)
  const n = L.count ?? 4
  const span = len / n
  const rise = Math.min(18, span * 0.22)
  const dx = (bx - ax) / len
  const dz = (bz - az) / len
  const half = (L.width ?? 16) / 2
  const tubes: THREE.BufferGeometry[] = []
  for (let i = 0; i < n; i++) {
    for (const side of [1, -1]) {
      const pts: THREE.Vector3[] = []
      for (let k = 0; k <= 16; k++) {
        const s = k / 16
        const d = (i + s) * span
        const x = ax + dx * d - dz * half * side
        const z = az + dz * d + dx * half * side
        const y = L.y + rise * 4 * s * (1 - s)
        pts.push(new THREE.Vector3(x, y, z))
        if (k % 2 === 0) lights.add(x, y + 0.8, z, [1.5, 1.25, 0.85], 2)
        if (k > 0 && k < 16 && k % 2 === 0) tubes.push(hanger(x, L.y, z, y))
      }
      tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.7, 6, false))
    }
  }
  const flat = tubes.map((t) => t.deleteAttribute('uv').deleteAttribute('normal').toNonIndexed())
  const g = mergeGeometries(flat)
  tubes.concat(flat).forEach((t) => t.dispose())
  return g ?? new THREE.BufferGeometry()
}

function hanger(x: number, y0: number, z: number, y1: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.12, 0.12, Math.max(0.1, y1 - y0), 4, 1, true).translate(
    x,
    (y0 + y1) / 2,
    z
  )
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

function hill(L: Landmark): THREE.BufferGeometry {
  const sg = L.sigma ?? 500
  const g = new THREE.PlaneGeometry(sg * 7, sg * 7, 40, 40).rotateX(-Math.PI / 2)
  const p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const r2 = p.getX(i) ** 2 + p.getZ(i) ** 2
    p.setY(i, (L.height ?? 200) * Math.exp(-r2 / (2 * sg * sg)) - 3)
  }
  return g.translate(L.x!, L.y, L.z!)
}

// ---------------------------------------------------------------- assembly
export function buildVenueObject(g: VenueGeometry, opts: { sky?: boolean } = {}): VenueObject {
  const shared: M.SharedUniforms = { uTime: { value: 0 }, uScale: { value: 800 } }
  const group = new THREE.Group()
  group.name = `venue:${g.id}`
  const lights = new Lights()
  const land = landTexture(g)
  const textures = [land]
  const add = (o: THREE.Object3D, name: string, order = 0): void => {
    o.name = name
    o.renderOrder = order
    group.add(o)
  }

  if (opts.sky !== false) {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), M.skyMaterial())
    ;(sky.material as THREE.Material).side = THREE.BackSide
    sky.frustumCulled = false
    add(sky, 'sky', -1000)
  }
  add(new THREE.Mesh(groundGeometry(g), M.groundMaterial(shared, land, g.radius)), 'ground')
  add(new THREE.Mesh(waterGeometry(g), M.waterMaterial(shared)), 'water')
  const bmat = M.buildingMaterial(shared)
  add(new THREE.Mesh(buildingsGeometry(g, lights), bmat), 'buildings')
  const { deck, body } = roadsAndBridges(g, lights)
  add(new THREE.Mesh(deck, M.roadMaterial(shared)), 'roads')
  add(
    new THREE.Mesh(body, new THREE.MeshBasicMaterial({ color: 0x0c0e14, side: THREE.DoubleSide })),
    'bridge-structure'
  )

  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(1.1, 1.2, 1.5) })
  const archMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.6, 0.38) })
  const farMat = M.buildingMaterial(shared, false)
  const farLines = new THREE.LineBasicMaterial({
    color: new THREE.Color(1.1, 1.2, 1.5),
    fog: false
  })
  for (const L of g.landmarks) {
    if (L.type === 'archBridge') add(new THREE.Mesh(archBridge(L, lights), archMat), 'arch-bridge')
    else if (L.type === 'rainbowFountain') add(fountain(L, shared), 'rainbow-fountain', 2)
    else heroLandmark(L, bmat, lights, lineMat).forEach((o) => add(o, L.type))
  }
  for (const L of g.far) {
    if (L.type === 'hill')
      add(new THREE.Mesh(hill(L), new THREE.MeshBasicMaterial({ color: 0x05060b })), 'far-hill')
    else heroLandmark(L, farMat, lights, farLines).forEach((o) => add(o, `far-${L.type}`))
  }

  const lg = lights.geometry()
  add(new THREE.Points(lg, M.lightsMaterial(shared)), 'lights', 1)
  if (g.terrain === null) {
    const refl = new THREE.Points(lg, M.lightReflectionMaterial(shared, land, g.radius, 0))
    refl.frustumCulled = false
    add(refl, 'light-reflections', 1)
  }

  return {
    group,
    update(time, pxScale) {
      shared.uTime.value = time
      shared.uScale.value = pxScale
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
    }
  }
}
