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

import type { DemoEnv } from './env.ts'

/**
 * 「这个服务由哪些单元组成」——纯定义，不建连、不启动、不读配置。
 * `startServer` / `createTestServer` / `generateOpenApi` 消费的都是这同一个值。
 */
export const server = defineServer<DemoEnv>(
  {
    app: { service: 'todo-demo', title: 'Todo Demo', version: '0.1.0' },
    roles: [{ key: 'demo.user', name: '演示用户', description: '可以创建 / 完成 / 删除待办', global: false }],
    stores: [memoryStore],
    configs: [settings],
    clients: [profileClient],
    services: [todoService],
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
