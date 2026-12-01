// Synthetic image builders for CV tests (no fixtures needed).
import type { Img } from '../../src/renderer/src/core/cv/raster'

export function canvas(
  w: number,
  h: number,
  bg: [number, number, number, number] = [255, 255, 255, 255]
): Img {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set(bg, i * 4)
  return { width: w, height: h, data }
}

export function fillRect(
  img: Img,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c: [number, number, number, number]
): Img {
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) img.data.set(c, (y * img.width + x) * 4)
  return img
}

export function fillCircle(
  img: Img,
  cx: number,
  cy: number,
  r: number,
  c: [number, number, number, number]
): Img {
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) img.data.set(c, (y * img.width + x) * 4)
  return img
}

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const smooth = (t: number): number => t * t * (3 - 2 * t)
function valueNoise(x: number, y: number, cell: number): number {
  const u = x / cell
  const v = y / cell
  const i = Math.floor(u)
  const j = Math.floor(v)
  const fx = smooth(u - i)
  const fy = smooth(v - j)
  const a = hash(i, j) * (1 - fx) + hash(i + 1, j) * fx
  const b = hash(i, j + 1) * (1 - fx) + hash(i + 1, j + 1) * fx
  return a * (1 - fy) + b * fy
}

/** Deterministic aperiodic smooth texture (2-octave value noise), content shifted by (dx, dy). */
export function texture(w: number, h: number, dx = 0, dy = 0): Img {
  const img = canvas(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const g =
        30 +
        140 * valueNoise(x - dx + 1000, y - dy + 1000, 14) +
        80 * valueNoise(x - dx + 1000, y - dy + 1000, 6)
      img.data.set([g, g, g, 255], (y * w + x) * 4)
    }
  return img
}

export function maskOf(img: Img, pred: (x: number, y: number) => boolean): Uint8Array {
  const m = new Uint8Array(img.width * img.height)
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) if (pred(x, y)) m[y * img.width + x] = 255
  return m
}

export const count = (m: Uint8Array): number => m.reduce((s, v) => s + (v ? 1 : 0), 0)
