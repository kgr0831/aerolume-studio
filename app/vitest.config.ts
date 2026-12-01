import { resolve } from 'path'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@renderer': resolve('src/renderer/src'), '@shared': resolve('src/shared') } },
  test: {
    include: ['tests/**/*.test.ts'],
    // real-model suites load onnxruntime-node at import time (no binary on some platforms, e.g. Intel macs):
    // they are collected only when asked for with CV_E2E=1
    exclude: process.env.CV_E2E ? configDefaults.exclude : [...configDefaults.exclude, 'tests/**/*.e2e.test.ts'],
    environment: 'node',
    // slower CI machines (Intel macOS runner) need more than the 5 s default for the planner suites
    testTimeout: 30_000
  }
})
