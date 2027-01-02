import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const packageRoot = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@taicode/demo-core': join(packageRoot, '../core/source/index.ts'),
    },
  },
  test: {
    include: ['source/**/*.test.ts'],
  },
})
