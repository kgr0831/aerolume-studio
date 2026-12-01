// Photo → 3D: monocular depth (Depth Anything V2) back-projected through a pinhole camera into a coloured point cloud,
// placed at the audience viewpoint the photo was taken from. A single-image "3D distillation" of a venue.
import type { Vec3 } from '@shared/types'

export interface DepthInput {
  width: number
  height: number
  /** 0..255, larger = nearer */
  depth: Uint8Array
  rgb: Uint8ClampedArray
}

export interface ReconOptions {
  /** horizontal field of view of the photo (phone main camera ≈ 65–75°) */
  fovDeg?: number
  /** metric distance assigned to the nearest / farthest depth value (m) — monocular depth is relative, so the user anchors it */
  near?: number
  far?: number
  /** depth values at or below this are treated as sky and dropped */
  skyCut?: number
  /** cap on output points */
  maxPoints?: number
}

export interface PointCloud {
  /** camera frame: x right, y up, z towards the viewer (scene is at −z), metres */
  positions: Float32Array
  colors: Float32Array
  count: number
}

/**
 * Disparity-linear mapping: 1/z = 1/far + d·(1/near − 1/far), d = depth/255. Relative-depth networks predict
 * (affine) inverse depth, so interpolating in 1/z keeps near structure detailed and far structure compressed.
 */
export function depthToPointCloud(m: DepthInput, o: ReconOptions = {}): PointCloud {
  const fov = ((o.fovDeg ?? 70) * Math.PI) / 180
  const near = o.near ?? 40
  const far = o.far ?? 1500
  const sky = o.skyCut ?? 6
  const max = o.maxPoints ?? 180_000
  const step = Math.max(1, Math.ceil(Math.sqrt((m.width * m.height) / max)))
  const f = m.width / 2 / Math.tan(fov / 2)
  const cx = m.width / 2,
    cy = m.height / 2
  const pos: number[] = [],
    col: number[] = []
  for (let v = 0; v < m.height; v += step)
    for (let u = 0; u < m.width; u += step) {
      const i = v * m.width + u
      const d = m.depth[i]
      if (d <= sky) continue
      const z = 1 / (1 / far + (d / 255) * (1 / near - 1 / far))
      pos.push(((u - cx) / f) * z, (-(v - cy) / f) * z, -z)
      col.push(m.rgb[i * 4] / 255, m.rgb[i * 4 + 1] / 255, m.rgb[i * 4 + 2] / 255)
    }
  return {
    positions: Float32Array.from(pos),
    colors: Float32Array.from(col),
    count: pos.length / 3
  }
}

/** yaw (rad, about +y) that turns the camera's −z axis from `from` towards `to` */
export function lookYaw(from: Vec3, to: Vec3): number {
  return Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]))
}

/** ASCII PLY (x y z red green blue) — opens in CloudCompare / MeshLab / Blender, input for 3DGS initialisation */
export function toPly(c: PointCloud): string {
  const lines = [
    'ply',
    'format ascii 1.0',
    `element vertex ${c.count}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header'
  ]
  for (let i = 0; i < c.count; i++)
    lines.push(
      `${c.positions[i * 3].toFixed(3)} ${c.positions[i * 3 + 1].toFixed(3)} ${c.positions[i * 3 + 2].toFixed(3)} ` +
        `${Math.round(c.colors[i * 3] * 255)} ${Math.round(c.colors[i * 3 + 1] * 255)} ${Math.round(c.colors[i * 3 + 2] * 255)}`
    )
  return lines.join('\n') + '\n'
}
