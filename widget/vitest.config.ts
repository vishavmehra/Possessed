import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'

// Own config so the widget's tests run without touching the root config. From the repo root:
//   node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    pool: 'threads',
    maxWorkers: 2,
  },
})
