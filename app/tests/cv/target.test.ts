import { describe, expect, it } from 'vitest'
import { flatBackground } from '../../src/renderer/src/core/cv/raster'
import {
  lineArt,
  maskBox,
  pickSubject,
  sampleTarget,
  segmentClassic
} from '../../src/renderer/src/core/cv/target'
import { canvas, fillRect, texture } from './synth'

const meta = { pipeline: 'test', models: [], ms: 0, device: 'classic' as const }

describe('mask -> ShapeTarget', () => {
  it('normalises into [-0.5,0.5] with aspect preserved and y up', () => {
    const img = fillRect(canvas(200, 120), 20, 40, 180, 120 - 40 + 40, [255, 0, 0, 255]) // 160 x 80 red bar
    const mask = segmentClassic(img)
    const { target } = sampleTarget(img, mask, { meta, maxPoints: 3000 })
    const xs = target.points.map((p) => p.x)
    const ys = target.points.map((p) => p.y)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-0.5)
    expect(Math.max(...xs)).toBeLessThanOrEqual(0.5)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.95)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.45)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.52)
    // top edge of the bar in px (y=40) must map to the max y (y up)
    const top = target.points.reduce((a, b) => (b.y > a.y ? b : a))
    expect(top.y).toBeCloseTo(0.25, 1)
    expect(target.points.every((p) => p.color[0] > 0.9 && p.color[1] < 0.1)).toBe(true)
    expect(target.points.every((p) => p.z === 0)).toBe(true)
    expect(target.width).toBe(200)
    expect(target.mask).toHaveLength(200 * 120)
    expect(target.contours).toHaveLength(1)
  })

  it('gives both outline (w=1) and interior points and respects maxPoints', () => {
    const img = fillRect(canvas(300, 300), 50, 50, 250, 250, [0, 0, 0, 255])
    const mask = segmentClassic(img)
    for (const max of [200, 2000, 20000]) {
      const { target } = sampleTarget(img, mask, { meta, maxPoints: max })
      expect(target.points.length).toBeLessThanOrEqual(max)
      expect(target.points.length).toBeGreaterThan(max * 0.5)
      const outline = target.points.filter((p) => p.w === 1).length
      const inner = target.points.length - outline
      expect(outline).toBeGreaterThan(20)
      expect(inner).toBeGreaterThan(outline)
    }
  })

  it('maps relative depth to z in [-0.5,0.5], closer = larger z', () => {
    const img = fillRect(canvas(100, 100), 10, 10, 90, 90, [0, 0, 0, 255])
    const mask = segmentClassic(img)
    const depth = new Float32Array(100 * 100).map((_, i) => i % 100) // closer to the right
    const { target } = sampleTarget(img, mask, { meta, depth, maxPoints: 2000 })
    const zs = target.points.map((p) => p.z)
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(-0.5)
    expect(Math.max(...zs)).toBeLessThanOrEqual(0.5)
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.9)
    const right = target.points.filter((p) => p.x > 0.3)
    const left = target.points.filter((p) => p.x < -0.3)
    expect(Math.min(...right.map((p) => p.z))).toBeGreaterThan(Math.max(...left.map((p) => p.z)))
  })

  it('line-art mode samples strokes only, evenly spaced', () => {
    const img = fillRect(canvas(120, 120), 30, 30, 90, 90, [0, 0, 0, 255])
    const strokes = lineArt(img)
    const { target, spacing } = sampleTarget(img, strokes, { meta, lines: true, maxPoints: 100 })
    expect(target.points.length).toBeLessThanOrEqual(100)
    expect(target.points.length).toBeGreaterThan(40)
    const box = maskBox(strokes, 120, 120)!
    for (let i = 0; i < target.points.length; i++)
      for (let j = i + 1; j < target.points.length; j++) {
        const a = target.points[i]
        const b = target.points[j]
        expect(Math.hypot(a.x - b.x, a.y - b.y) * box.size).toBeGreaterThanOrEqual(spacing - 1e-6)
      }
  })

  it('keeps every letter-like part and its holes', () => {
    const img = canvas(200, 80)
    fillRect(img, 10, 10, 60, 70, [0, 0, 0, 255])
    fillRect(img, 25, 25, 45, 55, [255, 255, 255, 255]) // "O" hole
    fillRect(img, 80, 10, 100, 70, [0, 0, 0, 255]) // "I"
    fillRect(img, 120, 60, 128, 68, [0, 0, 0, 255]) // "."
    const mask = segmentClassic(img)
    const { target } = sampleTarget(img, mask, { meta, maxPoints: 4000 })
    expect(target.contours).toHaveLength(4)
    const box = maskBox(mask, 200, 80)!
    const inHole = target.points.filter((p) => {
      const px = p.x * box.size + box.cx
      const py = -p.y * box.size + box.cy
      return px > 26 && px < 44 && py > 26 && py < 54
    })
    expect(inHole).toHaveLength(0)
  })
})

describe('subject selection among SAM candidates', () => {
  const W = 40
  const H = 30
  const rect = (x0: number, y0: number, x1: number, y1: number): Uint8Array => {
    const m = new Uint8Array(W * H)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 255
    return m
  }
  const subjectMask = rect(10, 8, 30, 22)
  const background = subjectMask.map((v) => (v ? 0 : 255))

  it('never returns a background-like candidate (covers most of the frame border)', () => {
    const pick = pickSubject(
      [
        { mask: background, score: 0.99 },
        { mask: subjectMask, score: 0.6 }
      ],
      rect(0, 0, 1, 1),
      W,
      H,
      false
    )
    expect(pick.from).toBe('sam')
    expect(pick.mask).toBe(subjectMask)
  })

  it('on flat-background graphics, defers to classic unless SAM agrees', () => {
    const odd = rect(2, 2, 38, 28) // "inside the box" mask that SAM likes on graphics
    expect(pickSubject([{ mask: odd, score: 0.95 }], subjectMask, W, H, true).from).toBe('classic')
    expect(
      pickSubject([{ mask: rect(10, 8, 30, 23), score: 0.9 }], subjectMask, W, H, true).from
    ).toBe('sam')
    expect(pickSubject([{ mask: odd, score: 0.95 }], subjectMask, W, H, false).from).toBe('sam')
  })

  it('flatBackground tells a logo on white from a textured photo', () => {
    expect(flatBackground(fillRect(canvas(64, 48), 20, 10, 40, 30, [200, 0, 0, 255]))).toBe(true)
    expect(flatBackground(texture(64, 48))).toBe(false)
  })
})
