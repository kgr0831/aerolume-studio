import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const app = resolve(__dirname, '../../..')
export default defineConfig({
  root: __dirname,
  publicDir: resolve(app, 'src/renderer/public'),
  resolve: {
    alias: { '@renderer': resolve(app, 'src/renderer/src'), '@shared': resolve(app, 'src/shared') }
  },
  plugins: [react()],
  server: { port: 5199, strictPort: true, fs: { allow: [app] } }
})
