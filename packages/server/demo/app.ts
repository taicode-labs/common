import { defineServer } from '../output/index.js'

import { auth } from './config/auth.ts'
import { appIdentity } from './config/identity.ts'
import { roles } from './config/roles.ts'
import { profileClient } from './profile/client.ts'
import { requestTimingPlugin } from './request-timing/plugin.ts'
import { settings } from './settings/config.ts'
import { settingsRoute } from './settings/routes.ts'
import {
  completeTodoRoute,
  createTodoRoute,
  healthRoute,
  helloRoute,
  listTodosRoute,
  removeTodoRoute,
} from './todo/routes.ts'
import { todoService } from './todo/service.ts'
import { memoryStore } from './todo/store.ts'

/**
 * 「这个服务由哪些单元组成」——纯定义，不建连、不启动、不读配置。
 * `startServer` / `createTestServer` / `generateOpenApi` 消费的都是这同一个值。
 *
 * 不需要写泛型：槽位从数组字面量推断，`DemoEnv` 由 `settings` 单元上的
 * `defineConfig<..., DemoEnv>` 合并上来（`createTestServer(...).env` 因此能看见应用扩展字段）。
 *
 * `plugins` 是唯一的 Fastify 逃生口（装饰器 / 钩子 / `onReady`），运行在 services 之后、
 * routes 之前；插件自己用 `uses` 声明依赖，出文档路径不执行它。
 *
 * 预置数据定义在 store 自己的 `seeds` 上：`development` / `test` 下装配完成后装载，
 * `reset()` 之后回到的也是它。
 */
export const server = defineServer({
  modules: {
    auth,
    stores: [memoryStore],
    configs: [settings],
    clients: [profileClient],
    services: [todoService],
    plugins: [requestTimingPlugin],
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
  manifest: {
    identity: appIdentity,
    roles,
  },
})
