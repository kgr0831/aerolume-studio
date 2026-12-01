import { expect, it } from 'vitest'
import { depthToPointCloud, lookYaw, toPly } from '@renderer/core/geo/photoRecon'

it('back-projects a depth map through a pinhole camera with disparity-linear metric depth', () => {
  const W = 64,
    H = 32
  const depth = new Uint8Array(W * H),
    rgb = new Uint8ClampedArray(W * H * 4).fill(200)
  for (let v = 0; v < H; v++)
    for (let u = 0; u < W; u++) depth[v * W + u] = v < 8 ? 0 : 40 + Math.round((v / H) * 215) // sky on top, nearer towards the bottom
  const c = depthToPointCloud(
    { width: W, height: H, depth, rgb },
    { fovDeg: 90, near: 10, far: 1000, maxPoints: 1e6 }
  )
  expect(c.count).toBe(W * (H - 8)) // sky rows dropped
  const z = (i: number): number => -c.positions[i * 3 + 2]
  expect(z(0)).toBeGreaterThan(z(c.count - 1)) // top (far) is farther than bottom (near)
  for (let i = 0; i < c.count; i++) expect(z(i)).toBeGreaterThanOrEqual(10 - 1e-6)
  // with a 90° FOV the left image edge lies on x = −z
  expect(c.positions[0] / z(0)).toBeCloseTo(-1, 5)
  expect(toPly(c).split('\n')[2]).toBe(`element vertex ${c.count}`)
  expect(lookYaw([0, 0, 0], [0, 0, -5])).toBeCloseTo(0, 9) // already looking down −z
  expect(lookYaw([0, 0, 0], [5, 0, 0])).toBeCloseTo(-Math.PI / 2, 9)
})
