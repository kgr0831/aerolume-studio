// Model registry (pure data, safe to import on the main thread). Ids/sizes/licenses verified on huggingface.co
// 2026-12-01; device support measured in Electron 44 (see docs/research/CV_FRONTIER_RESEARCH.md §5).

export type ModelKey = 'sam' | 'depth' | 'lines' | 'birefnet' | 'depth-hq-nc'
export type ModelTask =
  'background-removal' | 'depth-estimation' | 'mask-generation' | 'line-drawing'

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
    sha256: 'df4e518f3a958d2eba69cbc4e1fea63d3b0feb57f6aa4f8315a7575efcbc5e11'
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
