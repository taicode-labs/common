import { defineStore } from '../../output/index.js'
import { developmentTodosSeed } from './seed-development.ts'
import { baselineTodosSeed } from './seed.ts'

/** 一条待办 */
export interface Todo {
  readonly id: string
  readonly title: string
  readonly done: boolean
  readonly createdAt: string
}

/** store 的值类型单独导出：seed 模块要用它标注 `defineStoreSeed<MemoryStore>` */
export interface MemoryStore {
  connected: boolean
  todos: Map<string, Todo>
}

/**
 * store 层：**我们拥有的基础设施**，谁都不依赖它。
 *
 * 演示里是进程内一张表；换成数据库时，这里就是连接池 / 客户端的位置，`dispose` 负责关连接。
 * `connected` 只是把生命周期暴露出来，方便在 `/health` 里看到 `init` / `dispose` 确实被执行。
 */
export const memoryStore = defineStore({
  name: 'memory',
  create(ctx): MemoryStore {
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
  dispose(store) {
    store.connected = false
  },
  clean(store) {
    store.todos.clear()
  },
  seeds: [baselineTodosSeed, developmentTodosSeed],
})
