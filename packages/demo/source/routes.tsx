import { defineRoute } from '@taicode/common-web/module'

import { home } from './pages/home/page.js'

import type { WebAppRoute } from '@taicode/common-web/module'

/**
 * 路由表：每一项都是 defineRoute 声明的路由。
 *
 * 关于页用 dynamic import 返回页面模块，common 在首次访问时创建它；
 * 页面模块的 service 依赖仍由它自己的 uses 声明。
 */
export const routes: readonly WebAppRoute[] = [
  defineRoute({ path: '/', title: '任务', page: home }),
  defineRoute({
    path: '/about',
    title: '关于',
    page: () => import('./pages/about/page.js').then((module) => module.about),
  }),
]
