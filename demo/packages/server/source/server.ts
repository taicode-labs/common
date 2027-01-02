import { defineServer } from '@taicode/common-server'
import {
  appIdentity,
  memoryStore,
  profileClient,
  settings,
  todoService,
} from '@taicode/demo-core'

import { auth } from './config/auth.ts'
import { roles } from './config/roles.ts'
import { requestTimingPlugin } from './request-timing/plugin.ts'
import { settingsRoute } from './settings/routes.ts'
import {
  completeTodoRoute,
  createTodoRoute,
  healthRoute,
  helloRoute,
  listTodosRoute,
  removeTodoRoute,
} from './todo/routes.ts'

/**
 * HTTP 适配器：按自身需要组合业务单元，再追加 HTTP 专属的 auth、routes 与 plugins。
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
