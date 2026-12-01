// Venue files (docs/product/VENUE_FORMAT.md): loading + decoding to typed arrays. No three.js here.
import type { Vec3, Venue } from '@shared/types'
import { geoFrame, latLonToLocal, localToLatLon, type GeoFrame } from './projection'

/** shader styles for buildings - keep in sync with bake.py K_* constants */
export enum BuildingKind {
  Residential = 0,
  Office = 1,
  Culture = 2,
  Dim = 3,
  Sleek = 4,
  Gold = 5,
  Media = 6,
  Floodlit = 7,
  Heritage = 8,
  /** DDP aluminium panels with point LEDs */
  Panel = 9,
  /** apartment slab: balconies, stair cores, rooftop crown */
  Apartment = 10
}

export type LandmarkType =
  'lotteTower' | 'tower63' | 'nSeoulTower' | 'archBridge' | 'rainbowFountain' | 'hill' | 'loft'

export interface Landmark {
  type: LandmarkType
  x?: number
  y: number
  z?: number
  rotY?: number
  height?: number
  /** archBridge / rainbowFountain: deck centreline endpoints [x, z] */
  a?: [number, number]
  b?: [number, number]
  width?: number
  count?: number
  sigma?: number
  /** loft (DDP): rings resampled to equal length, y relative to the landmark base; building kind for the facade */
  levels?: Array<{ y: number; ring: Array<[number, number]> }>
  kind?: number
}

interface B64Polys {
  xz: string
  rings: string
  polys: string
  count: number
}
interface B64Lines {
  xz: string
  lines: string
  count: number
}

/** raw JSON as written by tools/venues/bake.py */
export interface VenueFile {
  format: 'aerolume-venue'
  version: number
  id: string
  origin: { lat: number; lon: number }
  radius: number
  elevation0: number
  q: number
  attribution: string
  source: Record<string, string | null>
  waterY: number | null
  buildings: B64Polys & { height: string; kind: string; base?: string }
  water: B64Polys
  roads: B64Lines & { cls: string }
  bridges: B64Lines & { y: string; width: string; rail: string }
  landcover: { n: number; size: number; green: string; water: string; trees?: string }
  terrain: { n: number; size: number; h: string } | null
  landmarks: Landmark[]
  far: Landmark[]
}

export interface PolySet {
  /** metres, [x0, z0, x1, z1, ...] of all ring vertices (rings are open) */
  xz: Float32Array
  /** vertex count per ring */
  rings: Uint32Array
  /** ring count per polygon (first ring = outer, others = holes) */
  polys: Uint16Array
}
export interface LineSet {
  xz: Float32Array
  /** vertex count per line */
  lines: Uint32Array
}

export interface VenueGeometry {
  id: string
  radius: number
  elevation0: number
  attribution: string
  frame: GeoFrame
  /** height = top above ground, base = bottom above ground (building:part min_height), both metres */
  buildings: PolySet & { height: Float32Array; base: Float32Array; kind: Uint8Array }
  water: PolySet
  roads: LineSet & { cls: Uint8Array }
  bridges: LineSet & { y: Float32Array; width: Uint8Array; rail: Uint8Array }
  /** n×n grids, row = z (north→south), col = x; trees: 255 woods, ~110 park, 0 none */
  landcover: { n: number; size: number; green: Uint8Array; water: Uint8Array; trees: Uint8Array }
  terrain: { n: number; size: number; h: Float32Array } | null
  landmarks: Landmark[]
  far: Landmark[]
}

export interface LoadedVenue {
  venue: Venue
  geometry: VenueGeometry
}

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors'

// ---------------------------------------------------------------- decoding
export function bytes(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
// little-endian typed views (every target platform is LE; atob output buffers start aligned)
export const i16 = (s: string): Int16Array => new Int16Array(bytes(s).buffer)
const u16 = (s: string): Uint16Array => new Uint16Array(bytes(s).buffer)
const u32 = (s: string): Uint32Array => new Uint32Array(bytes(s).buffer)
const scaled = (a: Int16Array | Uint16Array, q: number): Float32Array =>
  Float32Array.from(a, (v) => v * q)

export function decodeVenueFile(f: VenueFile): VenueGeometry {
  if (f.format !== 'aerolume-venue' || (f.version !== 1 && f.version !== 2))
    throw new Error(`unsupported venue file ${f.format} v${f.version}`)
  const q = f.q
  const polys = (p: B64Polys): PolySet => ({
    xz: scaled(i16(p.xz), q),
    rings: u32(p.rings),
    polys: u16(p.polys)
  })
  const lines = (l: B64Lines): LineSet => ({ xz: scaled(i16(l.xz), q), lines: u32(l.lines) })
  return {
    id: f.id,
    radius: f.radius,
    elevation0: f.elevation0,
    attribution: f.attribution,
    frame: geoFrame(f.origin.lat, f.origin.lon),
    buildings: {
      ...polys(f.buildings),
      height: scaled(u16(f.buildings.height), q),
      base: f.buildings.base
        ? scaled(u16(f.buildings.base), q)
        : new Float32Array(u16(f.buildings.polys).length),
      kind: bytes(f.buildings.kind)
    },
    water: polys(f.water),
    roads: { ...lines(f.roads), cls: bytes(f.roads.cls) },
    bridges: {
      ...lines(f.bridges),
      y: scaled(i16(f.bridges.y), q),
      width: bytes(f.bridges.width),
      rail: bytes(f.bridges.rail)
    },
    landcover: {
      ...f.landcover,
      green: bytes(f.landcover.green),
      water: bytes(f.landcover.water),
      trees: f.landcover.trees
        ? bytes(f.landcover.trees)
        : new Uint8Array(f.landcover.n * f.landcover.n)
    },
    terrain: f.terrain && { n: f.terrain.n, size: f.terrain.size, h: scaled(i16(f.terrain.h), q) },
    landmarks: f.landmarks,
    far: f.far
  }
}

/** bilinear ground height (m, venue datum) at local x/z; 0 for flat venues */
export function groundHeight(g: VenueGeometry, x: number, z: number): number {
  const t = g.terrain
  if (!t) return 0
  const n = t.n
  const step = t.size / (n - 1)
  const fx = Math.min(Math.max((x + t.size / 2) / step, 0), n - 1.001)
  const fz = Math.min(Math.max((z + t.size / 2) / step, 0), n - 1.001)
  const j = Math.floor(fx)
  const i = Math.floor(fz)
  const u = fx - j
  const w = fz - i
  const h = t.h
  return (
    (h[i * n + j] * (1 - u) + h[i * n + j + 1] * u) * (1 - w) +
    (h[(i + 1) * n + j] * (1 - u) + h[(i + 1) * n + j + 1] * u) * w
  )
}

// ---------------------------------------------------------------- loading
// Files live in src/renderer/public/venues -> served by Vite in dev, copied to out/renderer/venues in builds.
// Resolving against document.baseURI works for http://localhost (dev) and file://.../index.html (packaged).
export function venueUrl(file: string): string {
  return new URL(`venues/${file}`, document.baseURI).href
}

async function getJson<T>(file: string): Promise<T> {
  const r = await fetch(venueUrl(file))
  if (!r.ok) throw new Error(`venue file ${file}: HTTP ${r.status}`)
  return (await r.json()) as T
}

let indexPromise: Promise<Venue[]> | null = null
const cache = new Map<string, Promise<LoadedVenue>>()

/** venue metadata (index.json), cached */
export function listVenues(): Promise<Venue[]> {
  indexPromise ??= getJson<Venue[]>('index.json').catch((e) => {
    indexPromise = null
    throw e
  })
  return indexPromise
}

/** venue metadata + decoded geometry, cached per id */
export function loadVenue(id: string): Promise<LoadedVenue> {
  let p = cache.get(id)
  if (!p) {
    p = (async () => {
      const venue = (await listVenues()).find((v) => v.id === id)
      if (!venue) throw new Error(`unknown venue '${id}'`)
      return { venue, geometry: decodeVenueFile(await getJson<VenueFile>(venue.geometry)) }
    })()
    p.catch(() => cache.delete(id))
    cache.set(id, p)
  }
  return p
}

// ---------------------------------------------------------------- venue-level helpers
export const venueFrame = (v: Pick<Venue, 'lat' | 'lon'>): GeoFrame => geoFrame(v.lat, v.lon)

/** lat/lon/alt (m above venue datum) -> venue-local metres */
export const venueLatLonToLocal = (v: Venue, lat: number, lon: number, alt = 0): Vec3 =>
  latLonToLocal(venueFrame(v), lat, lon, alt)

/** venue-local metres -> lat/lon/alt */
export const venueLocalToLatLon = (v: Venue, p: Vec3): { lat: number; lon: number; alt: number } =>
  localToLatLon(venueFrame(v), p)

/**
 * Show frame = venue-local shifted so venue.showOrigin is (0,0,0) - the frame Formation/ShowPlan positions use.
 * <VenueScene anchor="show"> renders the venue in this frame; use this for viewpoints/camera presets.
 */
export const toShowFrame = (v: Venue, p: Vec3): Vec3 => [
  p[0] - v.showOrigin[0],
  p[1] - v.showOrigin[1],
  p[2] - v.showOrigin[2]
]

/** show-frame position (e.g. a drone) -> lat/lon/alt; alt is metres above the venue datum */
export const showToLatLon = (v: Venue, p: Vec3): { lat: number; lon: number; alt: number } =>
  venueLocalToLatLon(v, [p[0] + v.showOrigin[0], p[1] + v.showOrigin[1], p[2] + v.showOrigin[2]])
