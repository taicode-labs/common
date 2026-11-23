import { defineWebApp } from '@taicode/common-web/module'

import { http } from './http.client.js'
import { routes } from './routes.js'
import { shell } from './shell.js'
import { todos } from './todos.service.js'

/**
 * 槽位与路由表就是组合根：client / service 登记为入口，
 * 路由里的页面模块由 common 收集；根应用与 Suspense 由 common 内置。
 */
export const app = defineWebApp({
  clients: [http],
  services: [todos],
  routes,
  shell,
})
