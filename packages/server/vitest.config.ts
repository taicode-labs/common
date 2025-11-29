import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['source/**/*.test.ts'],
    exclude: ['output/**/*', 'node_modules/**/*'],
    pool: 'forks', // 在新进程中运行每个测试文件
    fileParallelism: false, // 避免文件级别的并行执行
    isolate: true, // 确保测试之间的隔离
    sequence: {
      concurrent: false // 顺序运行测试
    }
  }
})
