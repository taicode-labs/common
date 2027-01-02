import { lazy } from 'react'

import { defineRoute } from '@taicode/common-web/core'

import { HomePage } from './pages/home/page.js'
import { LabBoundary, LabLeafPage, LabPage } from './pages/lab/page.js'
import {
  labGoPath,
  labLeafLoader,
  labLeafPath,
  labLeafSearch,
  labProbeLoader,
} from './pages/lab/model.js'
import { Other, SharedB, SharedLayoutPage } from './pages/layouts/page.js'
import { ReferencePage } from './pages/reference/page.js'
import {
  referenceLoader,
  referenceRoutePath,
  referenceSearch,
} from './pages/reference/model.js'
import { Shell } from './shell.js'

const AboutPage = lazy(async () => {
  const { AboutPage: Component } = await import('./pages/about/page.js')
  return { default: Component }
})

const LazyPage = lazy(async () => {
  const { LazyPage: Component } = await import('./pages/layouts/lazy.js')
  return { default: Component }
})

/**
 * 路由树：页面节点带 component，有 children 时组件接收 children（布局不是独立概念）；
 * 没有 component 的分组只把 children 渲染下去。
 *
 * 根路由本身也是一条普通布局路由，导航与全局包装通过 children 组合。
 * 关于页和懒加载布局用 React.lazy + dynamic import，首次访问才加载组件；
 * 组件内部通过 useCore() 取 service，路由声明不需要 uses。
 *
 * 布局演示：`/layouts/shared` 是共享布局页面，切到它的子路由时保持挂载；
 * `/layouts/other` 是另一套布局节点，切进来会重新挂载。
 *
 * 路由参考：`/reference/:section?` 带可选参数、search schema 与 loader，
 * 页面里演示 props 注入与 useCore；动态路径不进导航摘要，外壳手动补了链接。
 */
export const routes = [
  defineRoute({
    path: '/',
    component: Shell,
    children: [
      defineRoute({ path: '', title: '任务', component: HomePage }),
      defineRoute({ path: '/about', title: '关于', component: AboutPage }),
      defineRoute({
        path: referenceRoutePath,
        title: '路由参考',
        search: referenceSearch,
        loader: referenceLoader,
        component: ReferencePage,
      }),
      /**
       * 实验台：故意把内核的几个边界情况放在一起。
       *
       * - `/lab/:scope` 的 loader 依赖一个 init 慢 800ms 的 service，用来验证 loader 与 init 的先后；
       * - 该节点带 error 组件，子节点 leaf/:id 的 loader 通过 `?fail=true` 抛错，用来验证错误是否冒泡；
       * - 子节点只写 `:id`，用来观察祖先参数在 props 与 router.match() 里是否可见；
       * - `/lab-go/:scope` 是函数式重定向，跳到实验台的叶子上。
       */
      defineRoute({
        path: '/lab',
        title: '内核实验台',
        children: [
          defineRoute({
            path: ':scope',
            title: '内核实验台',
            head: { title: '内核实验台', description: '故意复杂的内核实验场景' },
            loader: labProbeLoader,
            error: LabBoundary,
            component: LabPage,
            children: [
              defineRoute({
                path: labLeafPath,
                title: '实验叶子',
                search: labLeafSearch,
                loader: labLeafLoader,
                component: LabLeafPage,
              }),
            ],
          }),
        ],
      }),
      defineRoute({
        path: labGoPath,
        title: '重定向',
        redirect: (match) => `/lab/${match.params.scope ?? 'demo'}/leaf/1`,
      }),
      defineRoute({
        path: '/layouts',
        title: '布局演示',
        children: [
          defineRoute({
            path: 'shared',
            title: '布局 A',
            component: SharedLayoutPage,
            children: [
              defineRoute({ path: 'b', title: '布局 B', component: SharedB }),
              defineRoute({ path: 'lazy', title: '懒加载布局', component: LazyPage }),
            ],
          }),
          defineRoute({ path: 'other', title: '另一套布局', component: Other }),
        ],
      }),
    ],
  }),
]
