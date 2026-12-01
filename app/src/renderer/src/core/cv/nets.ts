// Pre/post-processing of the raw-ONNX nets, shared by both runners: native (main-process ONNX Runtime with
// DirectML/CoreML) and web (onnxruntime-web WebGPU/WASM in the CV worker). Pure TS, Node-testable.
// decode() always returns a map at the analysed image size, 0..1: silhouettes 1 = character, line maps 1 = paper.

import type { Img } from './raster'

export interface Feed {
  data: Float32Array
  dims: number[]
}
export interface Prepared {
  feeds: Record<string, Feed>
  decode(out: Feed): Float32Array
}

const S = 1024

/** Bilinear resize of a single-channel map. */
export function resizeMap(
  src: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Float32Array {
  const out = new Float32Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(sh - 1, y0 + 1)
    const ty = fy - y0
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(sw - 1, x0 + 1)
      const tx = fx - x0
      const a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx
      const b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx
      out[y * dw + x] = a * (1 - ty) + b * ty
    }
  }
  return out
}

/** RGBA composited over white -> three planar channels 0..255 at size dw x dh (bilinear). */
function planes(img: Img, dw: number, dh: number): Float32Array[] {
  const { width: w, height: h, data } = img
  const ch = [0, 1, 2].map(() => new Float32Array(w * h))
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] / 255
    for (let c = 0; c < 3; c++) ch[c][i] = data[i * 4 + c] * a + 255 * (1 - a)
  }
  return dw === w && dh === h ? ch : ch.map((p) => resizeMap(p, w, h, dw, dh))
}

const crop = (o: Feed, x0: number, y0: number, cw: number, chh: number): Float32Array => {
  const W = o.dims[o.dims.length - 1]
  const out = new Float32Array(cw * chh)
  for (let y = 0; y < chh; y++)
    out.set(o.data.subarray((y0 + y) * W + x0, (y0 + y) * W + x0 + cw), y * cw)
  return out
}

export function prepareNet(key: string, img: Img): Prepared {
  const { width: w, height: h } = img
  switch (key) {
    case 'animeseg': {
      // SkyTNT anime-segmentation inference.py: letterbox into 1024^2 (black), RGB / 255, sigmoid mask out
      const k = S / Math.max(w, h)
      const nw = Math.max(1, Math.round(w * k))
      const nh = Math.max(1, Math.round(h * k))
      const ox = Math.floor((S - nw) / 2)
      const oy = Math.floor((S - nh) / 2)
      const p = planes(img, nw, nh)
      const x = new Float32Array(3 * S * S)
      for (let c = 0; c < 3; c++)
        for (let y = 0; y < nh; y++)
          for (let xx = 0; xx < nw; xx++)
            x[c * S * S + (y + oy) * S + xx + ox] = p[c][y * nw + xx] / 255
      return {
        feeds: { img: { data: x, dims: [1, 3, S, S] } },
        decode: (o) => resizeMap(crop(o, ox, oy, nw, nh), nw, nh, w, h)
      }
    }
    case 'toonout': {
      // BiRefNet: stretch to 1024^2, ImageNet mean/std, sigmoid mask out
      const p = planes(img, S, S)
      const mean = [0.485, 0.456, 0.406]
      const std = [0.229, 0.224, 0.225]
      const x = new Float32Array(3 * S * S)
      for (let c = 0; c < 3; c++)
        for (let i = 0; i < S * S; i++) x[c * S * S + i] = (p[c][i] / 255 - mean[c]) / std[c]
      return {
        feeds: { image: { data: x, dims: [1, 3, S, S] } },
        decode: (o) => resizeMap(o.data, S, S, w, h)
      }
    }
    case 'mangaline': {
      // MangaLineExtraction: grey 0..255, [1,1,H,W] multiples of 16, padded white. A fixed 1024^2 canvas keeps one
      // compiled shape on DirectML/WebGPU (the net has no instance norm, so padding does not change the result).
      const k = Math.min(1, S / Math.max(w, h))
      const nw = Math.max(1, Math.round(w * k))
      const nh = Math.max(1, Math.round(h * k))
      const p = planes(img, nw, nh)
      const x = new Float32Array(S * S).fill(255)
      for (let y = 0; y < nh; y++)
        for (let xx = 0; xx < nw; xx++) {
          const i = y * nw + xx
          x[y * S + xx] = 0.299 * p[0][i] + 0.587 * p[1][i] + 0.114 * p[2][i]
        }
      return {
        feeds: { image: { data: x, dims: [1, 1, S, S] } },
        decode: (o) => {
          const m = crop(o, 0, 0, nw, nh)
          for (let i = 0; i < m.length; i++) m[i] = Math.min(1, Math.max(0, m[i] / 255))
          return nw === w && nh === h ? m : resizeMap(m, nw, nh, w, h)
        }
      }
    }
    case 'lines': {
      // Informative Drawings: RGB 0..1 [1,3,H,W], H and W multiples of 8 (instance norm: pad minimally, white)
      const W = Math.ceil(w / 8) * 8
      const H = Math.ceil(h / 8) * 8
      const p = planes(img, w, h)
      const x = new Float32Array(3 * W * H).fill(1)
      for (let c = 0; c < 3; c++)
        for (let y = 0; y < h; y++)
          for (let xx = 0; xx < w; xx++) x[c * W * H + y * W + xx] = p[c][y * w + xx] / 255
      return {
        feeds: { image: { data: x, dims: [1, 3, H, W] } },
        decode: (o) => crop(o, 0, 0, w, h)
      }
    }
  }
  throw new Error(`no pre-processing for net ${key}`)
}
