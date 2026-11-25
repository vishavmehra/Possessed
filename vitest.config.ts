import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'

// CPU budget: other projects run on this machine. Keep the worker pool tiny.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'shared/**/*.test.ts', 'worker/**/*.test.ts'],
    pool: 'threads',
    maxWorkers: 2,
    fileParallelism: true,
  },
})
