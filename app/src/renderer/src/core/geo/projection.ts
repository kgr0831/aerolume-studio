// Local tangent-plane projection around a venue origin. Keep in sync with tools/venues/bake.py `Frame`.
// Frame: x east, y up, z SOUTH (three.js), metres. Equirectangular with WGS84 radii at the origin
// latitude: < 0.5 m error within 3 km of the origin, which is all a venue covers.
import type { Vec3 } from '@shared/types'

const A = 6378137.0
const E2 = 6.69437999014e-3
const DEG = Math.PI / 180

export interface GeoFrame {
  lat0: number
  lon0: number
  /** metres per degree of longitude / latitude at lat0 */
  kx: number
  kz: number
}

export function geoFrame(lat0: number, lon0: number): GeoFrame {
  const s = Math.sin(lat0 * DEG)
  const w = 1 - E2 * s * s
  return {
    lat0,
    lon0,
    kx: ((DEG * A) / Math.sqrt(w)) * Math.cos(lat0 * DEG),
    kz: (DEG * A * (1 - E2)) / Math.pow(w, 1.5)
  }
}

/** lat/lon (+ altitude above the venue datum) -> venue-local [x, y, z] metres */
export function latLonToLocal(f: GeoFrame, lat: number, lon: number, alt = 0): Vec3 {
  return [(lon - f.lon0) * f.kx, alt, -(lat - f.lat0) * f.kz]
}

/** venue-local [x, y, z] -> { lat, lon, alt } */
export function localToLatLon(f: GeoFrame, p: Vec3): { lat: number; lon: number; alt: number } {
  return { lat: f.lat0 - p[2] / f.kz, lon: f.lon0 + p[0] / f.kx, alt: p[1] }
}

/** great-circle distance in metres (haversine, mean radius) - for sanity checks and UI */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a =
    Math.sin(((lat2 - lat1) * DEG) / 2) ** 2 +
    Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(((lon2 - lon1) * DEG) / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(a))
}
