import { defineRoute } from '@taicode/common-web/core'

import { OtherLayout } from './layouts/other-layout.js'
import { SharedLayout } from './layouts/shared-layout.js'
import { home } from './pages/home/page.js'
import { other, sharedA, sharedB } from './pages/layouts/page.js'

import type { WebAppRoute } from '@taicode/common-web/core'

/**
 * 路由表：每一项都是 defineRoute 声明的路由。
 *
 * 关于页用 dynamic import 返回页面模块，common 在首次访问时创建它；
 * 页面模块的 service 依赖仍由它自己的 uses 声明。
 *
 * layout 演示：布局 A / B / 懒加载共用 SharedLayout，切换时组件实例复用；
 * 「另一套布局」用 OtherLayout，切进来会重新挂载。
 */
export const routes: readonly WebAppRoute[] = [
  defineRoute({ path: '/', title: '任务', page: home }),
  defineRoute({
    path: '/about',
    title: '关于',
    page: () => import('./pages/about/page.js').then((module) => module.about),
  }),
  defineRoute({ path: '/layouts/a', title: '布局 A', page: sharedA, layout: SharedLayout }),
  defineRoute({ path: '/layouts/b', title: '布局 B', page: sharedB, layout: SharedLayout }),
  defineRoute({ path: '/layouts/other', title: '另一套布局', page: other, layout: OtherLayout }),
  defineRoute({
    path: '/layouts/lazy',
    title: '懒加载布局',
    page: () => import('./pages/layouts/lazy.js').then((module) => module.lazyPage),
    layout: SharedLayout,
  }),
]
