import { defineStore } from '../../output/index.js'

/** 一条待办 */
export interface Todo {
  readonly id: string
  readonly title: string
  readonly done: boolean
  readonly createdAt: string
}

/**
 * store 层：**我们拥有的基础设施**，谁都不依赖它。
 *
 * 演示里是进程内一张表；换成数据库时，这里就是连接池 / 客户端的位置，`dispose` 负责关连接。
 * `connected` 只是把生命周期暴露出来，方便在 `/health` 里看到 `init` / `dispose` 确实被执行。
 */
export const memoryStore = defineStore({
  name: 'memory',
  create(ctx) {
    // store / config 才能读 env；本 demo 用不到，这里保留引用以演示位置
    void ctx.env

    return {
      connected: false,
      todos: new Map<string, Todo>(),
    }
  },
  init(store) {
    store.connected = true
  },
  clean(store) {
    store.todos.clear()
  },
  dispose(store) {
    store.connected = false
  },
  seeds: [
    {
      name: 'baseline-todos',
      load(value, ctx) {
        const { env } = ctx
        const createdAt = '2026-01-01T00:00:00.000Z'
        // 直接写 store 而不是走 todoService.add()：种子要确定性 id 与固定顺序。
        value.todos.set('seed-milk', { id: 'seed-milk', title: '买牛奶', done: false, createdAt })
        value.todos.set('seed-docs', { id: 'seed-docs', title: '写文档', done: true, createdAt })

        // 预置数据可以按 env 分支：开发环境多一条，测试断言仍只有上面两条。
        if (env.ENV === 'development') {
          value.todos.set('seed-dev', { id: 'seed-dev', title: '开发环境专属待办', done: false, createdAt })
        }
      },
    },
  ],
})
