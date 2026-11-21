import { defineConfig } from 'vitest/config'

/**
 * demo 自己的测试配置：从 `packages/server` 执行
 *
 * ```bash
 * pnpm run demo:test
 * ```
 *
 * 与框架源码的单测分开跑：demo 消费的是**构建产物** `output/`，脚本会先 build。
 * `env` 在测试文件加载前注入——框架的 env 模块在首次 import 时快照外部环境变量，
 * 所以测试身份与测试库目标必须在这之前就位。
 */
export default defineConfig({
  test: {
    include: ['demo/**/*.test.ts'],
    pool: 'forks',
    fileParallelism: false,
    env: {
      // 测试入口默认身份；环境闸门只接受 development / test
      ENV: 'test',
      LOG_LEVEL: 'silent',
      // 不真的连库：demo 没有数据库单元，假连接串只用于通过 `_test` schema 闸门。
      // 测试库目标就是 `DATABASE_URL`——没有第二个变量、也不做派生。
      DATABASE_URL: 'postgres://demo:demo@localhost:5432/todo_demo?schema=todo_demo_test',
    },
  },
})
