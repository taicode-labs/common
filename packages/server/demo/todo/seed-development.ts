import { defineStoreSeed } from '../../output/index.js'

import type { MemoryStore } from './store.ts'

/** 开发环境专属演示数据：独立 seed 模块，不混入生产 / 测试共用的基线 */
export const developmentTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'development-todos',
  environments: ['development'],
  load(value) {
    const createdAt = '2026-01-01T00:00:00.000Z'
    value.todos.set('seed-dev', { id: 'seed-dev', title: '开发环境专属待办', done: false, createdAt })
  },
  clean(value) {
    value.todos.delete('seed-dev')
  },
})
