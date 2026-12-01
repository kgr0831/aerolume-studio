// Shared contract between CV core, show engine, venue data and UI.
// Units: metres, seconds, RGB 0..1. World frame: x east, y up, z south (three.js default, right-handed).

export type Vec3 = [number, number, number]
export type RGB = [number, number, number]

/** One perceived target shape, produced by CV core from an image or a video frame. */
export interface ShapeTarget {
  /** source size in px */
  width: number
  height: number
  /** binary foreground mask, row-major, 0/255, length width*height (optional for vector inputs) */
  mask?: Uint8Array
  /** closed outer/inner contours in px, ordered */
  contours: Array<Array<[number, number]>>
  /**
   * Dense candidate points, normalized: x,y in [-0.5,0.5] (y up), z in [-0.5,0.5] (towards viewer, from depth),
   * color sampled from source, w = saliency/importance weight in [0,1].
   */
  points: Array<{ x: number; y: number; z: number; color: RGB; w: number }>
  meta: { pipeline: string; models: string[]; ms: number; device: 'native' | 'webgpu' | 'wasm' | 'classic' }
}

/** Video / multi-keyframe input → time-indexed targets with optional point correspondences. */
export interface ShapeSequence {
  frames: Array<{ t: number; target: ShapeTarget }>
  /** optional tracks: tracks[k][f] = index into frames[f].target.points (or -1), from optical flow / point tracking */
  tracks?: number[][]
}

export type FormationMode = 'outline' | 'fill' | 'volume'

/** A formation = N drone slots at one keyframe. */
export interface Formation {
  name: string
  positions: Vec3[] // world metres, relative to show origin (venue anchor)
  colors: RGB[]
  /** symmetric Chamfer distance (m) between slots and the source shape, when built from a ShapeTarget */
  chamfer?: number
}

export interface DroneLimits {
  maxSpeed: number // m/s horizontal
  maxVerticalSpeed: number // m/s
  maxAccel: number // m/s^2
  minSeparation: number // m
  maxAltitude: number // m AGL (KR rule of thumb: 150 m without special approval)
}

/** A synchronized transition segment: all drones move t0→t1 with a quintic min-jerk profile through waypoints. */
export interface Segment {
  t0: number
  t1: number
  /** per drone: list of waypoints (≥2). Lane-avoidance adds intermediate depth waypoints. */
  paths: Vec3[][]
  colorsFrom: RGB[]
  colorsTo: RGB[]
  kind: 'transition' | 'hold'
}

export interface ShowPlan {
  droneCount: number
  limits: DroneLimits
  segments: Segment[]
  duration: number
  keyframes: Formation[]
}

export interface Violation {
  t: number
  kind: 'separation' | 'speed' | 'accel' | 'altitude' | 'geofence'
  drones: number[]
  value: number
  limit: number
}

export interface ShowMetrics {
  chamfer: number[] // per keyframe, m
  minSeparation: number
  totalDistance: number
  maxDistance: number
  peakSpeed: number
  peakAccel: number
  violations: Violation[]
  batteryMarginPct: number
}

/** A drone launch + show location at a venue (barge on the river, park lawn, plaza). */
export interface ShowSite {
  id: string
  nameKo: string
  kind: 'water' | 'park'
  /** show-box anchor / launch pad centre in venue-local metres (x east, y up, z south) */
  origin: Vec3
  /** id of the audience viewpoint the formation faces */
  facing: string
  /** free space around the pad (m): open water for barges, distance to buildings for parks */
  clearance?: number | null
}

/** Seoul venue (baked 3D context). */
export interface Venue {
  id: string // e.g. 'nodeul'
  nameKo: string
  nameEn: string
  lat: number
  lon: number
  /** show box anchor in venue-local metres (origin = lat/lon) */
  showOrigin: Vec3
  showBox: { width: number; height: number; depth: number }
  /** audience viewpoints for "view from" camera presets */
  viewpoints: Array<{ id: string; nameKo: string; position: Vec3; target: Vec3 }>
  /** baked geometry file relative to resources/venues (see docs/product/VENUE_FORMAT.md) */
  geometry: string
  /** several launch/show sites (first = default); see tools/venues/sites.py */
  showSites?: ShowSite[]
  /** airspace notes shown in the safety panel (reference only, not legal advice) */
  airspace: Array<{ kind: 'P' | 'R' | 'CTR' | 'note'; label: string; polygon?: Array<[number, number]>; note: string }>
}
