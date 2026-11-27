import { defineI18n, defineWeb, browserPlatform } from '@taicode/common-web/core'

import { http } from './http.client.js'
import { labReady } from './lab-ready.service.js'
import { routes } from './routes.js'
import { shell } from './shell.js'
import { todos } from './todos.service.js'
import { todosStats } from './todos-stats.service.js'

import type english from './locales/en.json'

/**
 * 槽位与路由表就是组合根：client / service 登记为入口，
 * 路由组件由 common 按树挂载；根应用与 Suspense 由 common 内置。
 */
export const app = defineWeb(browserPlatform, {
  clients: [http],
  services: [todos, todosStats, labReady],
  routes,
  shell,
  ui: {
    // 英文语言包只作为 type 引入：key 的类型由它推断，运行时按需加载
    i18n: defineI18n<typeof english>({
      defaultLocale: 'zh-CN',
      locales: {
        en: () => import('./locales/en.json').then((module) => module.default),
      },
    }),
  },
})

/** 应用类型：页面用它给 useCore 标出 env 与可消费的 service */
export type DemoApp = typeof app
