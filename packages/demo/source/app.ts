import { defineWebApp } from '@taicode/common-web/module'

import { http } from './http.client.js'
import { root } from './root.app.js'
import { router } from './router.js'
import { todos } from './todos.service.js'

/**
 * 按层收拢模块；装配器从 root 出发按 uses 收集闭包，
 * 页面由 router 的 uses 带入，所以不用逐层登记。
 */
export const app = defineWebApp({
  clients: [http],
  services: [todos],
  routers: [router],
  app: root,
})
