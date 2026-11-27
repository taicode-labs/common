import { defineWeb } from '@taicode/common-web/core'

import { http } from './http.client.js'
import { labReady } from './lab-ready.service.js'
import { routes } from './routes.js'
import { shell } from './shell.js'
import { todos } from './todos.service.js'
import { todosStats } from './todos-stats.service.js'

/**
 * 槽位与路由表就是组合根：client / service 登记为入口，
 * 路由组件由 common 按树挂载；根应用与 Suspense 由 common 内置。
 */
export const app = defineWeb({
  clients: [http],
  services: [todos, todosStats, labReady],
  routes,
  shell,
  ui: {
    i18n: {
      defaultLocale: 'zh-CN',
      fallbackLocale: 'zh-CN',
      locales: {
        'zh-CN': {
          'shell.pending': '{count} 项未完成 · @taicode/common-web',
          'shell.theme': '主题',
          'shell.theme.light': '浅色',
          'shell.theme.dark': '深色',
          'shell.theme.system': '跟随系统',
          'shell.locale': '语言',
          'shell.locale.zh-CN': '中文',
          'shell.locale.en': 'English',
          'shell.nav.reference': '路由参考',
          'shell.nav.lab': '内核实验台',
          'shell.note': 'client → service → router → app',
          'lab.greeting': '{name}，你好',
        },
        en: {
          'shell.pending': '{count} pending · @taicode/common-web',
          'shell.theme': 'Theme',
          'shell.theme.light': 'Light',
          'shell.theme.dark': 'Dark',
          'shell.theme.system': 'System',
          'shell.locale': 'Language',
          'shell.locale.zh-CN': '中文',
          'shell.locale.en': 'English',
          'shell.nav.reference': 'Routes',
          'shell.nav.lab': 'Kernel lab',
          'shell.note': 'client → service → router → app',
          'lab.greeting': 'Hello, {name}',
        },
      },
    },
  },
})

/** 应用类型：页面用它给 useCore 标出 env 与可消费的 service */
export type DemoApp = typeof app
