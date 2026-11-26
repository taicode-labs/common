import { defineWebApp } from '@taicode/common-web/core'

import { http } from './http.client.js'
import { routes } from './routes.js'
import { shell } from './shell.js'
import { todos } from './todos.service.js'

/**
 * 槽位与路由表就是组合根：client / service 登记为入口，
 * 路由组件由 common 按树挂载；根应用与 Suspense 由 common 内置。
 */
export const app = defineWebApp({
  clients: [http],
  services: [todos],
  routes,
  shell,
})

/** 应用类型：页面用它给 useWebCore 标出 env 与可消费的 service */
export type DemoApp = typeof app
