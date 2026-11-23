import { createElement } from 'react'

import { defineWebModule } from '@taicode/common-web/module'

import { about } from './pages/about/page.js'
import { home } from './pages/home/page.js'

import type { ReactElement } from 'react'

export interface WebRoute {
  readonly path: string
  readonly title: string
  render(): ReactElement
}

export interface HashRouter {
  readonly routes: readonly WebRoute[]
  current(): string
  subscribe(listener: () => void): () => void
  navigate(path: string): void
}

function readPath(): string {
  const path = window.location.hash.replace(/^#/, '')
  return path === '' ? '/' : path
}

function createHashRouter(routes: readonly WebRoute[]): HashRouter {
  const listeners = new Set<() => void>()
  window.addEventListener('hashchange', () => {
    for (const listener of listeners) listener()
  })

  return {
    routes,
    current: readPath,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    navigate(path) {
      window.location.hash = path
    },
  }
}

/** router 模块只做「page → 路由」的组装，路由库本身可以任意替换 */
export const router = defineWebModule('react:router', {
  name: 'router',
  uses: [home, about],
  create: ({ pages }) => createHashRouter([
    { path: '/', title: '任务', render: () => createElement(pages.home) },
    { path: '/about', title: '关于', render: () => createElement(pages.about) },
  ]),
})
