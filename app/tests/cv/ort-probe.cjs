// Diagnostics (CI, macOS): run one ONNX model with one execution provider in plain Node, outside Electron.
//   node tests/cv/ort-probe.cjs <onnxruntime-node dir> <model.onnx> <coreml|cpu|webgpu|dml>
// Separates ONNX Runtime/provider problems from problems that only appear inside Electron's processes.
const ort = require(require('path').resolve(process.argv[2]))
const [file, ep] = process.argv.slice(3)
;(async () => {
  const s = await ort.InferenceSession.create(file, { executionProviders: [ep], logSeverityLevel: 3 })
  const dims = (s.inputMetadata[0].shape ?? [1, 1, 1024, 1024]).map((d) => (typeof d === 'number' && d > 0 ? d : 1024))
  const x = new ort.Tensor('float32', new Float32Array(dims.reduce((a, b) => a * b, 1)).fill(255), dims)
  const t = Date.now()
  const out = Object.values(await s.run({ [s.inputNames[0]]: x }))[0]
  const rss = (process.memoryUsage().rss / 1e9).toFixed(2)
  console.log(`probe ${ep}: ok ${Date.now() - t} ms, out ${out.dims.join('x')}, rss ${rss} GB`)
})().catch((e) => {
  console.log(`probe ${ep}: error ${String(e).slice(0, 300)}`)
  process.exit(1)
})
