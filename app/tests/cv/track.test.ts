import { describe, expect, it } from 'vitest'
import { toGray } from '../../src/renderer/src/core/cv/raster'
import {
  associate,
  buildPyramid,
  buildSequence,
  chainTracks,
  lucasKanade,
  temporalMajority
} from '../../src/renderer/src/core/cv/track'
import { canvas, texture } from './synth'

const meta = { pipeline: 'test', models: [], ms: 0, device: 'classic' as const }

describe('temporal correspondence', () => {
  it('pyramidal LK recovers a sub-pixel shift and a large shift', () => {
    for (const [dx, dy] of [
      [1.4, -0.7],
      [11.3, 6.6]
    ]) {
      const a = texture(160, 120)
      const b = texture(160, 120, dx, dy)
      const A = buildPyramid(toGray(a), 160, 120)
      const B = buildPyramid(toGray(b), 160, 120)
      const pts = Float32Array.from([40, 40, 80, 60, 120, 80, 60, 90])
      const { out, ok } = lucasKanade(A, B, pts)
      for (let k = 0; k < 4; k++) {
        expect(ok[k]).toBe(1)
        expect(out[2 * k] - pts[2 * k]).toBeCloseTo(dx, 0)
        expect(Math.abs(out[2 * k] - pts[2 * k] - dx)).toBeLessThan(0.15)
        expect(Math.abs(out[2 * k + 1] - pts[2 * k + 1] - dy)).toBeLessThan(0.15)
      }
    }
  })

  it('flags textureless points as unreliable', () => {
    const flat = canvas(64, 64)
    const P = buildPyramid(toGray(flat), 64, 64)
    expect(lucasKanade(P, P, Float32Array.from([32, 32])).ok[0]).toBe(0)
  })

  it('associates one-to-one within radius', () => {
    const map = associate(
      Float32Array.from([0, 0, 10, 0, 50, 50]),
      Float32Array.from([10.5, 0, 0.4, 0]),
      2
    )
    expect(Array.from(map)).toEqual([1, 0, -1])
  })

  it('chains tracks and starts new ones for births', () => {
    const tracks = chainTracks([Int32Array.from([1, -1]), Int32Array.from([0, 1, -1])], [2, 3, 2])
    // frame0 pt0 -> f1 pt1 -> f2 pt1; frame0 pt1 dies; f1 pt0 is born -> f2 pt0; f1 pt2 is born and dies
    expect(tracks).toEqual([
      [0, 1, 1],
      [1, -1, -1],
      [-1, 0, 0],
      [-1, 2, -1]
    ])
  })

  it('majority vote removes a one-frame dropout', () => {
    const on = new Uint8Array(4).fill(255)
    const off = new Uint8Array(4)
    expect(Array.from(temporalMajority([on, off, on])[1])).toEqual([255, 255, 255, 255])
  })

  it('moving textured disc -> stable shared frame, tracks that follow the motion', () => {
    const W = 160
    const H = 120
    const frames = [0, 1, 2, 3, 4].map((f) => {
      const tex = texture(W, H, 4 * f, 2 * f)
      const img = canvas(W, H)
      const mask = new Uint8Array(W * H)
      const cx = 60 + 4 * f
      const cy = 55 + 2 * f
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= 30 * 30) {
            mask[y * W + x] = 255
            img.data.set(tex.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (y * W + x) * 4)
          }
      return { t: f / 10, img, mask }
    })
    const seq = buildSequence(frames, { meta, maxPoints: 400 })
    expect(seq.frames).toHaveLength(5)
    const tracks = seq.tracks!
    const full = tracks.filter((tr) => tr.every((i) => i >= 0))
    expect(full.length).toBeGreaterThan(seq.frames[0].target.points.length * 0.6)
    // a full-length track moves with the disc: +4 px/frame in x == +4/size per frame normalised
    const size = 30 * 2 + 1 + 4 * 4 // union box of the 5 discs (x extent dominates)
    const drift = full.map(
      (tr) => seq.frames[4].target.points[tr[4]].x - seq.frames[0].target.points[tr[0]].x
    )
    drift.sort((a, b) => a - b)
    expect(drift[drift.length >> 1]).toBeCloseTo(16 / size, 1)
    for (const fr of seq.frames)
      for (const p of fr.target.points) expect(Math.abs(p.x)).toBeLessThanOrEqual(0.5)
  })
})
