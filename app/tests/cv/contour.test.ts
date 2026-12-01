import { describe, expect, it } from 'vitest'
import {
  findBorders,
  maskContours,
  signedArea,
  simplifyClosed,
  type Pt
} from '../../src/renderer/src/core/cv/contour'

function mask(w: number, h: number, pred: (x: number, y: number) => boolean): Uint8Array {
  const m = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (pred(x, y)) m[y * w + x] = 255
  return m
}

describe('Suzuki-Abe contours + Douglas-Peucker', () => {
  it('square -> one outer border simplified to its 4 corners', () => {
    const m = mask(20, 20, (x, y) => x >= 5 && x < 15 && y >= 5 && y < 15)
    const { contours, raw } = maskContours(m, 20, 20)
    expect(raw).toHaveLength(1)
    expect(raw[0].points).toHaveLength(36) // 4 * (10 - 1) boundary pixels
    expect(contours).toHaveLength(1)
    expect(contours[0]).toHaveLength(4)
    expect(signedArea(contours[0])).toBe(81)
    const xs = contours[0].map((p) => p[0])
    expect(Math.min(...xs)).toBe(5)
    expect(Math.max(...xs)).toBe(14)
  })

  it('ring -> outer (+area) followed by its hole (-area), with hierarchy', () => {
    const m = mask(
      30,
      30,
      (x, y) => x >= 5 && x < 25 && y >= 5 && y < 25 && !(x >= 10 && x < 20 && y >= 10 && y < 20)
    )
    const raw = findBorders(m, 30, 30)
    expect(raw.map((b) => b.hole)).toEqual([false, true])
    expect(raw[1].parent).toBe(0)
    const { contours } = maskContours(m, 30, 30)
    expect(contours).toHaveLength(2)
    expect(signedArea(contours[0])).toBeGreaterThan(0)
    expect(signedArea(contours[1])).toBeLessThan(0)
  })

  it('island inside a hole and a second blob are separate outers, sorted by area', () => {
    const m = mask(60, 40, (x, y) => {
      const ring = x >= 2 && x < 30 && y >= 2 && y < 30 && !(x >= 6 && x < 26 && y >= 6 && y < 26)
      const island = x >= 12 && x < 20 && y >= 12 && y < 20
      const blob = x >= 40 && x < 50 && y >= 5 && y < 15
      return ring || island || blob
    })
    const raw = findBorders(m, 60, 40)
    expect(raw.filter((b) => !b.hole)).toHaveLength(3)
    const island = raw.find((b) => !b.hole && b.points.some((p) => p[0] === 12 && p[1] === 12))!
    expect(raw[island.parent].hole).toBe(true)
    const { contours } = maskContours(m, 60, 40)
    expect(contours).toHaveLength(4)
    expect(contours.map((c) => Math.sign(signedArea(c)))).toEqual([1, -1, 1, 1])
  })

  it('handles thin 1-px lines and single pixels without hanging', () => {
    const m = mask(20, 20, (x, y) => (y === 10 && x > 2 && x < 17) || (x === 1 && y === 1))
    const raw = findBorders(m, 20, 20)
    expect(raw).toHaveLength(2)
    expect(raw.find((b) => b.points.length === 1)).toBeTruthy()
  })

  it('DP keeps a circle within eps', () => {
    const pts: Pt[] = Array.from({ length: 400 }, (_, i) => [
      50 + 40 * Math.cos((i / 400) * 2 * Math.PI),
      50 + 40 * Math.sin((i / 400) * 2 * Math.PI)
    ])
    const s = simplifyClosed(pts, 0.5)
    expect(s.length).toBeLessThan(80)
    expect(s.length).toBeGreaterThan(12)
    for (const p of s) expect(Math.abs(Math.hypot(p[0] - 50, p[1] - 50) - 40)).toBeLessThan(1e-9)
  })
})
