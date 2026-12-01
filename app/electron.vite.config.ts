import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: {
    resolve: { alias: shared },
    // second entry: the utility process that hosts native ONNX Runtime (src/main/cvNative.ts forks out/main/cvHost.js)
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), cvHost: resolve('src/main/cv/host.ts') } } }
  },
  preload: {},
  renderer: {
    resolve: {
      alias: { '@renderer': resolve('src/renderer/src'), ...shared }
    },
    plugins: [react(), tailwindcss()],
    worker: { format: 'es' }
  }
})
