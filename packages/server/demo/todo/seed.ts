import { defineStoreSeed } from '../../output/index.js'

import type { MemoryStore } from './store.ts'

/**
 * seed 是独立声明的模块：放进哪个 store 的 `seeds` 数组，就写哪个 store。
 *
 * 直接写 store 而不是走 `todoService.add()`：预置数据要确定性 id 与固定顺序。
 * `load` 必须幂等——dev 重启会重跑，而 dev 不清库。
 */
export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-todos',
  load(value, ctx) {
    const { env } = ctx
    const createdAt = '2026-01-01T00:00:00.000Z'
    value.todos.set('seed-milk', { id: 'seed-milk', title: '买牛奶', done: false, createdAt })
    value.todos.set('seed-docs', { id: 'seed-docs', title: '写文档', done: true, createdAt })

    // 预置数据可以按 env 分支：开发环境多一条，测试断言仍只有上面两条。
    if (env.ENV === 'development') {
      value.todos.set('seed-dev', { id: 'seed-dev', title: '开发环境专属待办', done: false, createdAt })
    }
  },
  clean(value) {
    // 清库逻辑跟着数据定义走：seed 清掉整张表，再由 load 重建基线
    value.todos.clear()
  },
})
