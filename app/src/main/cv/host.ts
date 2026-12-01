// Utility-process host for native CV inference (ONNX Runtime). Runs outside the main process so a failure inside
// the native runtime (macOS: an allocator abort in ORT's CPU arena took the whole app down) ends only this process;
// src/main/cvNative.ts then rejects the call and the renderer falls back to WebGPU/WASM.
import { createNativeCv, type Feed } from './native'

type Req = { id: number; op: 'info' | 'ensure' | 'run'; args: unknown[] }

const port = process.parentPort
const cv = createNativeCv({ modelDir: process.env.AEROLUME_MODEL_DIR ?? '.' })

port.on('message', async ({ data }: { data: Req }) => {
  const { id, op, args } = data
  try {
    const result =
      op === 'info'
        ? await cv.info()
        : op === 'ensure'
          ? await cv.ensure(args[0] as string, (progress) => port.postMessage({ id, progress }))
          : await cv.run(args[0] as string, args[1] as Record<string, Feed>)
    port.postMessage({ id, result })
  } catch (e) {
    port.postMessage({ id, error: e instanceof Error ? e.message : String(e) })
  }
})
