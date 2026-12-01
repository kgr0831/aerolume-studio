import { describe, expect, it } from 'vitest'
import {
  alphaMask,
  canny,
  cleanMask,
  otsu,
  thresholdMask
} from '../../src/renderer/src/core/cv/raster'
import { segmentClassic } from '../../src/renderer/src/core/cv/target'
import { canvas, count, fillCircle, fillRect } from './synth'

describe('classic raster ops', () => {
  it('otsu splits a bimodal histogram between the modes', () => {
    const v = [...Array(500).fill(40), ...Array(300).fill(200)]
    const t = otsu(v)
    expect(t).toBeGreaterThanOrEqual(40)
    expect(t).toBeLessThan(200)
  })

  it('threshold finds dark-on-light and light-on-dark (auto polarity)', () => {
    const a = fillRect(canvas(64, 48), 10, 10, 30, 40, [20, 20, 20, 255])
    const b = fillRect(canvas(64, 48, [0, 0, 0, 255]), 10, 10, 30, 40, [250, 240, 230, 255])
    for (const img of [a, b]) {
      const m = thresholdMask(img)
      expect(count(m)).toBe(20 * 30)
      expect(m[20 * 64 + 20]).toBe(255)
      expect(m[0]).toBe(0)
    }
  })

  it('threshold separates a coloured logo from a coloured background', () => {
    const img = fillCircle(canvas(64, 64, [30, 60, 160, 255]), 32, 32, 14, [230, 180, 20, 255])
    const m = thresholdMask(img)
    expect(Math.abs(count(m) - Math.PI * 14 * 14)).toBeLessThan(60)
  })

  it('adaptive threshold survives a lighting gradient', () => {
    const img = canvas(96, 64)
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 96; x++) img.data.set([255 - x, 255 - x, 255 - x, 255], (y * 96 + x) * 4)
    fillRect(img, 60, 20, 80, 40, [40, 40, 40, 255])
    const m = thresholdMask(img, 'adaptive')
    expect(m[30 * 96 + 70]).toBe(255)
    expect(m[30 * 96 + 20]).toBe(0)
  })

  it('cleanMask removes specks, fills pinholes, keeps every significant part', () => {
    const w = 100
    const m = new Uint8Array(w * w)
    const rect = (x0: number, y0: number, x1: number, y1: number, v: number): void => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = v
    }
    rect(10, 10, 40, 40, 255) // letter 1
    rect(60, 10, 90, 40, 255) // letter 2
    rect(24, 24, 26, 26, 0) // pinhole
    rect(70, 70, 71, 71, 255) // speck
    const c = cleanMask(m, w, w)
    expect(c[25 * w + 25]).toBe(255)
    expect(c[70 * w + 70]).toBe(0)
    expect(c[25 * w + 75]).toBe(255)
  })

  it('alpha wins when the image is transparent, and keepAt selects a prompted part', () => {
    const img = canvas(50, 50, [0, 0, 0, 0])
    fillRect(img, 5, 5, 20, 20, [255, 0, 0, 255])
    fillRect(img, 30, 30, 45, 45, [0, 255, 0, 255])
    expect(count(alphaMask(img)!)).toBe(2 * 15 * 15)
    const only = segmentClassic(img, { keepAt: [35 * 50 + 35] })
    expect(only[10 * 50 + 10]).toBe(0)
    expect(only[35 * 50 + 35]).toBe(255)
  })

  it('canny yields a thin closed outline of a square', () => {
    const e = canny(fillRect(canvas(60, 60), 15, 15, 45, 45, [0, 0, 0, 255]))
    const n = count(e)
    expect(n).toBeGreaterThan(4 * 25)
    expect(n).toBeLessThan(4 * 30 * 3)
    expect(e[30 * 60 + 30]).toBe(0)
  })
})
