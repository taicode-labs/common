import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const packageRoot = dirname(fileURLToPath(import.meta.url))

/**
 * demo-service 自己的测试配置：从 `demo/packages/server` 执行
 *
 * ```bash
 * pnpm run demo:test
 * ```
 *
 * 与框架源码的单测分开跑：demo 通过包入口消费 common 与 `@taicode/demo-core` 的构建产物。
 * `env` 在测试文件加载前注入——框架的 env 模块在首次 import 时快照外部环境变量，
 * 所以测试身份与测试库目标必须在这之前就位。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@taicode/demo-core': join(packageRoot, '../core/source/index.ts'),
    },
  },
  test: {
    include: ['source/**/*.test.ts'],
    pool: 'forks',
    fileParallelism: false,
  },
})
