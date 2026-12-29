import { defineApp } from '@taicode/common-web/core'

import { http } from './http.client.js'
import { i18n } from './i18n/config.js'
import { labReady } from './lab-ready.service.js'
import { routes } from './routes.js'
import { Shell } from './shell.js'
import { todos } from './todos.service.js'
import { todosStats } from './todos-stats.service.js'

/**
 * layers 与路由表就是组合根：client / service 登记为入口，
 * 路由组件由 common 按树挂载；根应用与 Suspense 由 common 内置。
 */
export const app = defineApp({
  layers: {
    clients: [http],
    services: [todos, todosStats, labReady],
    routes,
  },
  config: {
    shell: Shell,
    i18n,
  },
})

/** 应用类型：页面用它给 useCore 标出 env 与可消费的 service */
export type DemoApp = typeof app
