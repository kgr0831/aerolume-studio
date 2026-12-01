// Classic raster ops (framework-free, runs in Node, worker and main thread).
// Port/extension of engine/src/cv/{preprocess,components}.c: threshold, morphology, connected components.

/** RGBA image, ImageData-compatible. */
export interface Img {
  width: number
  height: number
  data: Uint8ClampedArray | Uint8Array
}

export type Mask = Uint8Array // 0 | 255, row-major

/** ITU-R BT.601 luma, 0..255. */
export function toGray(img: Img): Float32Array {
  const { data } = img
  const out = new Float32Array(img.width * img.height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4)
    out[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
  return out
}

/** Separable Gaussian blur with clamped borders. */
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.5))
  const k = new Float32Array(2 * r + 1)
  let sum = 0
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma))
  for (let i = 0; i < k.length; i++) k[i] /= sum
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -r; i <= r; i++) s += k[i + r] * src[y * w + Math.min(w - 1, Math.max(0, x + i))]
      tmp[y * w + x] = s
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -r; i <= r; i++) s += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]
      out[y * w + x] = s
    }
  return out
}

/** Otsu threshold over values in [0,255]. Returns t such that foreground = v > t. */
export function otsu(values: ArrayLike<number>): number {
  const hist = new Float64Array(256)
  for (let i = 0; i < values.length; i++) hist[Math.max(0, Math.min(255, Math.round(values[i])))]++
  const n = values.length
  let sumAll = 0
  for (let i = 0; i < 256; i++) sumAll += i * hist[i]
  let wB = 0
  let sumB = 0
  let best = -1
  let t = 127
  for (let i = 0; i < 256; i++) {
    wB += hist[i]
    if (wB === 0) continue
    const wF = n - wB
    if (wF === 0) break
    sumB += i * hist[i]
    const mB = sumB / wB
    const mF = (sumAll - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > best) {
      best = between
      t = i
    }
  }
  return t
}

/** Median RGB of the 1-px image border: the background colour estimate for flat-background inputs. */
export function borderColor(img: Img): [number, number, number] {
  const { width: w, height: h, data } = img
  const ch: number[][] = [[], [], []]
  const push = (x: number, y: number): void => {
    const p = (y * w + x) * 4
    for (let c = 0; c < 3; c++) ch[c].push(data[p + c])
  }
  for (let x = 0; x < w; x++) {
    push(x, 0)
    push(x, h - 1)
  }
  for (let y = 1; y < h - 1; y++) {
    push(0, y)
    push(w - 1, y)
  }
  return ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1]) as [number, number, number]
}

/** True when >= 90% of border pixels are within 30 RGB levels of the median border colour (graphics, studio shots). */
export function flatBackground(img: Img): boolean {
  const { width: w, height: h, data } = img
  const bg = borderColor(img)
  let near = 0
  let total = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (y !== 0 && y !== h - 1 && x !== 0 && x !== w - 1) continue
      const p = (y * w + x) * 4
      total++
      if (Math.hypot(data[p] - bg[0], data[p + 1] - bg[1], data[p + 2] - bg[2]) <= 30) near++
    }
  return near >= total * 0.9
}

/** Mask from alpha if the image is meaningfully transparent (>=1% of pixels with alpha<128), else null. */
export function alphaMask(img: Img): Mask | null {
  const n = img.width * img.height
  const m = new Uint8Array(n)
  let transparent = 0
  for (let i = 0; i < n; i++) {
    const a = img.data[i * 4 + 3]
    if (a >= 128) m[i] = 255
    else transparent++
  }
  return transparent >= n * 0.01 && transparent < n ? m : null
}

/**
 * Classic foreground mask.
 * 'otsu': Otsu on RGB distance from the border (background) colour, so polarity and colour are automatic.
 * 'adaptive': Bradley local-mean threshold on luma (uneven lighting), polarity from the border luma.
 */
export function thresholdMask(img: Img, method: 'otsu' | 'adaptive' = 'otsu'): Mask {
  const { width: w, height: h, data } = img
  const n = w * h
  const out = new Uint8Array(n)
  const bg = borderColor(img)
  if (method === 'otsu') {
    const d = new Float32Array(n)
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const dr = data[p] - bg[0]
      const dg = data[p + 1] - bg[1]
      const db = data[p + 2] - bg[2]
      d[i] = Math.min(255, Math.sqrt(dr * dr + dg * dg + db * db) / 1.732)
    }
    const t = Math.max(otsu(d), 12) // never call sensor noise foreground
    for (let i = 0; i < n; i++) out[i] = d[i] > t ? 255 : 0
    return out
  }
  const g = toGray(img)
  const bgLuma = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]
  const darkFg = bgLuma > 127
  const ii = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += g[y * w + x]
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row
    }
  }
  // ponytail: shapes wider than ~2r get hollow interiors (Bradley limitation); use otsu for big solid shapes
  const r = Math.max(4, Math.round(Math.max(w, h) / 8))
  const c = 0.12 // Bradley & Roth: 15% below/above the local mean, slightly relaxed
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w, x + r + 1)
      const s =
        ii[y1 * (w + 1) + x1] -
        ii[y0 * (w + 1) + x1] -
        ii[y1 * (w + 1) + x0] +
        ii[y0 * (w + 1) + x0]
      const mean = s / ((x1 - x0) * (y1 - y0))
      const v = g[y * w + x]
      out[y * w + x] = (darkFg ? v < mean * (1 - c) : v > mean * (1 + c)) ? 255 : 0
    }
  }
  return out
}

/** Binary dilate/erode with a (2r+1)^2 square, separable. Outside pixels count as background. */
export function morph(src: Mask, w: number, h: number, r: number, op: 'dilate' | 'erode'): Mask {
  if (r <= 0) return src.slice()
  const dil = op === 'dilate'
  const pass = (a: Mask, horizontal: boolean): Mask => {
    const o = new Uint8Array(a.length)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = dil ? 0 : 255
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x
          const yy = horizontal ? y : y + k
          const s = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : a[yy * w + xx]
          if (dil ? s : !s) {
            v = dil ? 255 : 0
            break
          }
        }
        o[y * w + x] = v
      }
    return o
  }
  return pass(pass(src, true), false)
}

/** Connected components (8-connectivity for foreground, 4 for background like Suzuki-Abe). */
export function components(
  m: Mask,
  w: number,
  h: number,
  value: 0 | 255,
  conn: 4 | 8
): { labels: Int32Array; areas: number[]; touchesBorder: boolean[] } {
  const labels = new Int32Array(w * h).fill(-1)
  const areas: number[] = []
  const touchesBorder: boolean[] = []
  const queue = new Int32Array(w * h)
  for (let seed = 0; seed < w * h; seed++) {
    if ((m[seed] ? 255 : 0) !== value || labels[seed] >= 0) continue
    const id = areas.length
    let head = 0
    let tail = 0
    let border = false
    labels[seed] = id
    queue[tail++] = seed
    while (head < tail) {
      const p = queue[head++]
      const x = p % w
      const y = (p / w) | 0
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (conn === 4 && dx !== 0 && dy !== 0)) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if ((m[q] ? 255 : 0) === value && labels[q] < 0) {
            labels[q] = id
            queue[tail++] = q
          }
        }
    }
    areas.push(tail)
    touchesBorder.push(border)
  }
  return { labels, areas, touchesBorder }
}

/**
 * Denoise a raw mask: open+close (radius r), drop specks (< max(minArea, 0.5% of the largest blob)),
 * fill pinholes. Keeps every significant component (letters, logo parts), unlike the C engine's largest-only.
 * `keepAt`: if given, keep only components containing one of these pixel indices (prompt fallback).
 */
export function cleanMask(
  raw: Mask,
  w: number,
  h: number,
  opts: { radius?: number; keepAt?: number[] } = {}
): Mask {
  const r = opts.radius ?? 1
  let m = r > 0 ? morph(morph(raw, w, h, r, 'erode'), w, h, r, 'dilate') : raw.slice()
  if (r > 0) m = morph(morph(m, w, h, r, 'dilate'), w, h, r, 'erode')
  const fg = components(m, w, h, 255, 8)
  const largest = fg.areas.reduce((a, b) => Math.max(a, b), 0)
  const minArea = Math.max(8, w * h * 0.0001, largest * 0.005)
  let keep = fg.areas.map((a) => a >= minArea)
  if (opts.keepAt?.length) {
    const hit = new Set(opts.keepAt.map((p) => fg.labels[p]).filter((l) => l >= 0))
    if (hit.size) keep = fg.areas.map((_, i) => hit.has(i))
  }
  for (let i = 0; i < m.length; i++) m[i] = fg.labels[i] >= 0 && keep[fg.labels[i]] ? 255 : 0
  const bg = components(m, w, h, 0, 4)
  const minHole = Math.max(4, largest * 0.0005)
  for (let i = 0; i < m.length; i++) {
    const l = bg.labels[i]
    if (l >= 0 && !bg.touchesBorder[l] && bg.areas[l] < minHole) m[i] = 255
  }
  return m
}

/** Sobel gradient magnitude, gx, gy. */
export function sobel(
  g: Float32Array,
  w: number,
  h: number
): { mag: Float32Array; gx: Float32Array; gy: Float32Array } {
  const mag = new Float32Array(w * h)
  const gx = new Float32Array(w * h)
  const gy = new Float32Array(w * h)
  const at = (x: number, y: number): number =>
    g[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = at(x - 1, y - 1),
        b = at(x, y - 1),
        c = at(x + 1, y - 1)
      const d = at(x - 1, y),
        f = at(x + 1, y)
      const k = at(x - 1, y + 1),
        l = at(x, y + 1),
        n = at(x + 1, y + 1)
      const sx = c + 2 * f + n - a - 2 * d - k
      const sy = k + 2 * l + n - a - 2 * b - c
      const i = y * w + x
      gx[i] = sx
      gy[i] = sy
      mag[i] = Math.hypot(sx, sy)
    }
  return { mag, gx, gy }
}

/** Edge importance in [0,1]: Sobel magnitude of the blurred luma, normalised by its 98th percentile. */
export function edgeStrength(img: Img): Float32Array {
  const { mag } = sobel(blur(toGray(img), img.width, img.height, 1), img.width, img.height)
  const ref = percentile(mag, 0.98) || 1
  for (let i = 0; i < mag.length; i++) mag[i] = Math.min(1, mag[i] / ref)
  return mag
}

/** Canny edges (blur, Sobel, non-max suppression, hysteresis). Thresholds auto from Otsu on magnitude. */
export function canny(img: Img, sigma = 1.2): Mask {
  return cannyGray(toGray(img), img.width, img.height, sigma)
}

export function cannyGray(gray: Float32Array, w: number, h: number, sigma = 1.2): Mask {
  const { mag, gx, gy } = sobel(blur(gray, w, h, sigma), w, h)
  const max = mag.reduce((a, b) => Math.max(a, b), 0) || 1
  const scaled = new Float32Array(mag.length)
  for (let i = 0; i < mag.length; i++) scaled[i] = (mag[i] / max) * 255
  const hi = Math.max(otsu(scaled), 20)
  const lo = hi * 0.5
  const nms = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const m = scaled[i]
      if (m < lo) continue
      const ang = Math.atan2(gy[i], gx[i])
      const dx = Math.round(Math.cos(ang))
      const dy = Math.round(Math.sin(ang))
      if (m >= scaled[i + dy * w + dx] && m >= scaled[i - dy * w - dx]) nms[i] = m
    }
  const out = new Uint8Array(w * h)
  const stack: number[] = []
  for (let i = 0; i < nms.length; i++)
    if (nms[i] >= hi && !out[i]) {
      out[i] = 255
      stack.push(i)
      while (stack.length) {
        const p = stack.pop()!
        const x = p % w
        const y = (p / w) | 0
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const q = ny * w + nx
            if (!out[q] && nms[q] >= lo) {
              out[q] = 255
              stack.push(q)
            }
          }
      }
    }
  return out
}

export function percentile(a: ArrayLike<number>, q: number): number {
  if (!a.length) return 0
  const s = Float32Array.from(a).sort()
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]
}

/** Nearest-neighbour resize of a single-channel raster. */
export function resizeNearest<T extends Uint8Array | Float32Array>(
  src: T,
  w: number,
  h: number,
  W: number,
  H: number
): T {
  const out = new (src.constructor as { new (n: number): T })(W * H)
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / H))
    for (let x = 0; x < W; x++)
      out[y * W + x] = src[sy * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / W))]
  }
  return out
}
