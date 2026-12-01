// Web demo build: the same renderer as the desktop app, with the browser shim (src/renderer/src/platform).
import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  root: resolve('src/renderer'),
  base: './',
  publicDir: resolve('src/renderer/public'),
  resolve: { alias: { '@renderer': resolve('src/renderer/src'), '@shared': resolve('src/shared') } },
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  build: { outDir: resolve('web-dist'), emptyOutDir: true, chunkSizeWarningLimit: 6000 }
})
