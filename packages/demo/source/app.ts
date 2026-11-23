import { defineWebApp } from '@taicode/common-web/module'

import { http } from './http.client.js'
import { about } from './pages/about/page.js'
import { home } from './pages/home/page.js'
import { root } from './root.app.js'
import { router } from './router.js'
import { todos } from './todos.service.js'

/**
 * 按层收拢模块；装配器仍从 root 出发按 uses 收集闭包，
 * 所以这里只关心「有哪些模块」，不用手写顺序。
 */
export const app = defineWebApp({
  clients: [http],
  services: [todos],
  pages: [home, about],
  routers: [router],
  app: root,
})
