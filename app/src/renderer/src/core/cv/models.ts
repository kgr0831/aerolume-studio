// Model registry (pure data: imported by the renderer AND by the main process's native runner, which only downloads
// what is listed here). Ids/sizes/licences/SHA-256 verified on huggingface.co 2026-12-01; device support and latency
// measured on an RTX 5060 Laptop (see docs/research/CV_FRONTIER_RESEARCH.md §5).

export type ModelKey =
  'sam' | 'depth' | 'lines' | 'animeseg' | 'mangaline' | 'toonout' | 'birefnet' | 'depth-hq-nc'
export type ModelTask =
  'background-removal' | 'depth-estimation' | 'mask-generation' | 'line-drawing' | 'silhouette'

export interface ModelSpec {
  key: ModelKey
  id: string
  task: ModelTask
  license: string
  /** false = non-commercial weights: only loaded when the caller passes allowNonCommercial */
  commercial: boolean
  /** dtype per device; null = do not try that device */
  dtype: { webgpu: string | null; wasm: string | null }
  sizeMB: { webgpu: number; wasm: number }
  /** raw ONNX file in the repo (models run with onnxruntime-web directly, not transformers.js) */
  file?: string
  /** SHA-256 of `file`, checked after download */
  sha256?: string
  /** raw-file models: also runnable by the native (main-process ONNX Runtime) path */
  native?: boolean
  note?: string
}

export const MODELS: Record<ModelKey, ModelSpec> = {
  // SAM 2.1 Hiera-Tiny: click prompts ('prompt') and automatic box prompt ('subject'). Image embedding is cached.
  sam: {
    key: 'sam',
    id: 'onnx-community/sam2.1-hiera-tiny-ONNX',
    task: 'mask-generation',
    license: 'Apache-2.0',
    commercial: true,
    dtype: { webgpu: 'fp16', wasm: 'fp32' },
    sizeMB: { webgpu: 78, wasm: 156 }
  },
  // Depth Anything V2 Small (Apache-2.0; Base/Large are CC-BY-NC)
  depth: {
    key: 'depth',
    id: 'onnx-community/depth-anything-v2-small',
    task: 'depth-estimation',
    license: 'Apache-2.0',
    commercial: true,
    dtype: { webgpu: 'fp16', wasm: 'q8' },
    sizeMB: { webgpu: 50, wasm: 27 }
  },
  // Informative Drawings "contour" (Chan, Durand, Isola, CVPR 2022; MIT): photo -> clean line drawing for 'lineart'.
  // Inked illustrations do not need it (classical ink extraction is exact); photos do.
  lines: {
    key: 'lines',
    id: 'ipsilondev/informative-drawings-onnx',
    task: 'line-drawing',
    license: 'MIT',
    commercial: true,
    dtype: { webgpu: 'fp16', wasm: 'fp16' },
    sizeMB: { webgpu: 8.6, wasm: 8.6 },
    file: 'contour.onnx',
    sha256: 'df4e518f3a958d2eba69cbc4e1fea63d3b0feb57f6aa4f8315a7575efcbc5e11',
    native: true
  },
  // anime-segmentation (SkyTNT; ISNet trained on anime characters; Apache-2.0): the character silhouette for line
  // art. RTX 5060: 32 ms native DirectML, 131 ms browser WebGPU, 1.1 GB VRAM.
  animeseg: {
    key: 'animeseg',
    id: 'skytnt/anime-seg',
    task: 'silhouette',
    license: 'Apache-2.0',
    commercial: true,
    dtype: { webgpu: 'fp32', wasm: 'fp32' },
    sizeMB: { webgpu: 176, wasm: 176 },
    file: 'isnetis.onnx',
    sha256: 'f15622d853e8260172812b657053460e20806f04b9e05147d49af7bed31a6e99',
    native: true
  },
  // MangaLineExtraction (ljsabc; MIT): an artist-like trace of a drawing's structural lines (outline, hair strands,
  // eyes, folds) with fills/screentones removed. RTX 5060: 166 ms native DirectML, 0.9 s browser WebGPU.
  mangaline: {
    key: 'mangaline',
    id: 'hironow/MangaLineExtraction-ONNX',
    task: 'line-drawing',
    license: 'MIT',
    commercial: true,
    dtype: { webgpu: 'fp16', wasm: 'fp16' },
    sizeMB: { webgpu: 86, wasm: 86 },
    file: 'line-fp16.onnx',
    sha256: 'ef72b54c9660a94f9f348821b7c47f067ac0f7a43862e2111d9e261387f3d050',
    native: true
  },
  // ToonOut (BiRefNet fine-tuned on anime, Muratori & Seytre 2025; MIT): sharpest anime silhouettes, but native only
  // (BiRefNet does not fit WebGPU's shader limits) and ~7.6 GB VRAM on DirectML. Opt-in: models: { silhouette: 'toonout' }.
  toonout: {
    key: 'toonout',
    id: 'sprited/birefnet-toonout-onnx',
    task: 'silhouette',
    license: 'MIT',
    commercial: true,
    dtype: { webgpu: null, wasm: null },
    sizeMB: { webgpu: 492, wasm: 492 },
    file: 'birefnet-toonout-fp16.onnx',
    sha256: '213a8a98ee426ef8f02d247eb5a5a9889359e37c2e1e7e31e282d61034d08a83',
    native: true,
    note: '네이티브(DirectML) 전용 · VRAM 약 7.6 GB'
  },
  // BiRefNet-lite (dichotomous segmentation). Opt-in: models: { subject: 'birefnet' }.
  birefnet: {
    key: 'birefnet',
    id: 'onnx-community/BiRefNet_lite-ONNX',
    task: 'background-removal',
    license: 'MIT',
    commercial: true,
    dtype: { webgpu: 'fp16', wasm: null },
    sizeMB: { webgpu: 115, wasm: 224 },
    note: 'ORT-web 1.31 WebGPU: needs 17 storage buffers/stage (Dawn max 16); WASM: out of memory at 1024². Works with native ONNX Runtime.'
  },
  // Opt-in only: sharper relative depth, CC-BY-NC-4.0 weights (not for commercial shows)
  'depth-hq-nc': {
    key: 'depth-hq-nc',
    id: 'onnx-community/depth-anything-v2-base',
    task: 'depth-estimation',
    license: 'CC-BY-NC-4.0',
    commercial: false,
    dtype: { webgpu: 'fp16', wasm: 'q8' },
    sizeMB: { webgpu: 195, wasm: 102 }
  }
}

export function resolveModel(keyOrId: string): ModelSpec {
  const m =
    (MODELS as Record<string, ModelSpec>)[keyOrId] ??
    Object.values(MODELS).find((s) => s.id === keyOrId)
  if (!m) throw new Error(`Unknown CV model: ${keyOrId}`)
  return m
}
