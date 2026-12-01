// Model registry (pure data, safe to import on the main thread). Ids/sizes/licenses verified on huggingface.co
// 2026-12-01; device support measured in Electron 44 (see docs/research/CV_FRONTIER_RESEARCH.md §5).

export type ModelKey = 'sam' | 'depth' | 'birefnet' | 'depth-hq-nc'
export type ModelTask = 'background-removal' | 'depth-estimation' | 'mask-generation'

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
