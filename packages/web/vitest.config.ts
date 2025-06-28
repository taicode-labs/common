import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['source/**/*.test.ts', 'source/**/*.test.tsx'],
    exclude: ['output/**/*', 'node_modules/**/*'],
    setupFiles: ['./vitest.setup.ts'],
    environment: 'jsdom',
  },
  esbuild: {
    target: 'es2022'
  }
})
