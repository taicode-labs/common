import { defineServer } from '../output/index.js'

import {
  completeTodoRoute,
  createTodoRoute,
  healthRoute,
  helloRoute,
  listTodosRoute,
  removeTodoRoute,
  settingsRoute,
} from './routes.ts'
import { memoryStore } from './units/memory-store.ts'
import { profileClient } from './units/profile-client.ts'
import { settings } from './units/settings.ts'
import { todoService } from './units/todo-service.ts'

import type { AppEnv } from '../output/index.js'
import type { DemoEnv } from './env.ts'

/**
 * 「这个服务由哪些单元组成」——纯定义，不建连、不启动、不读配置。
 * `startServer` / `createTestServer` / `generateOpenApi` 消费的都是这同一个值。
 */
export const server = defineServer(
  {
    app: { service: 'todo-demo', title: 'Todo Demo', version: '0.1.0' },
    roles: [{ key: 'demo.user', name: '演示用户', description: '可以创建 / 完成 / 删除待办', global: false }],
    stores: [memoryStore],
    configs: [settings],
    clients: [profileClient],
    services: [todoService],
    // 类型载体（运行期不存在）：不写显式泛型，各槽位才能从数组字面量推断出精确视图
    env: (env: AppEnv<DemoEnv>): void => {
      void env
    },
  },
  {
    routes: [
      healthRoute,
      settingsRoute,
      listTodosRoute,
      createTodoRoute,
      completeTodoRoute,
      removeTodoRoute,
      helloRoute,
    ],
  },
)
