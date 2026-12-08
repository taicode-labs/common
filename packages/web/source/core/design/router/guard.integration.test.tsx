import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineWeb } from '../app/define.js'
import { defineService } from '../unit/define.js'
import { defineGuard } from './guard.js'
import { mountWebApp } from '../app/mount.js'
import { browserPlatform } from '../../builtin/platform/index.js'
import { defineRoute } from './route.js'

import type { ReactElement, ReactNode } from 'react'

function pageOf(content: string): () => ReactElement {
  return function Page(): ReactElement {
    return <main>{content}</main>
  }
}

function layoutOf(content: string): (props: { readonly children?: ReactNode }) => ReactElement {
  return function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
    return <section>{content}{children}</section>
  }
}

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

describe('defineWeb guards', () => {
  it('只由命中的叶子执行一次，拿到合并后的 meta、完整参数与 uses 里的 service', async () => {
    const session = defineService({ name: 'session', create: () => ({ user: 'alice' }) })
    const seen: Array<{
      path: string
      meta: Record<string, unknown>
      access: unknown
      params: Record<string, unknown>
      search: unknown
      hash: string
      user: unknown
    }> = []
    const record = defineGuard({
      uses: [session],
      run: ({ path, meta, access, params, search, hash, services }) => {
        seen.push({ path, meta: { ...meta }, access, params: { ...params }, search, hash, user: services.session.user })
      },
    })

    window.history.replaceState({}, '', '/projects/demo/reports/7?tab=open#top')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      guards: [record],
      services: [session],
      routes: [defineRoute({
        path: '/projects/:projectId',
        title: '项目',
        access: 'authenticated',
        component: layoutOf('projects'),
        children: [defineRoute({
          path: 'reports/:id',
          title: '报表',
          access: 'report:read',
          component: pageOf('report'),
        })],
      })],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('report') })

    // 父节点也是页面节点，但守卫只在命中的叶子上跑一次
    expect(seen).toEqual([{
      path: '/projects/demo/reports/7',
      meta: {},
      access: ['authenticated', 'report:read'],
      params: { projectId: 'demo', id: '7' },
      search: {},
      hash: 'top',
      user: 'alice',
    }])

    await act(async () => { await mount.unmount() })
  })

  it('返回字符串时立即短路重定向，被拦截页面的 loader 不执行', async () => {
    const order: string[] = []
    const first = defineGuard({ run: ({ path }) => { order.push(`first:${path}`) } })
    const gate = defineGuard({
      run: ({ path, access }) => {
        order.push(`gate:${path}`)
        if (access === 'authenticated') return '/login'
      },
    })
    const last = defineGuard({ run: ({ path }) => { order.push(`last:${path}`) } })

    window.history.replaceState({}, '', '/private')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      guards: [first, gate, last],
      routes: [
        defineRoute({
          path: '/private',
          title: '私有',
          access: 'authenticated',
          component: pageOf('private'),
          loader: () => {
            order.push('loader:/private')
            return null
          },
        }),
        defineRoute({ path: '/login', title: '登录', component: pageOf('login') }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('login') })
    expect(container.textContent).not.toContain('private')

    expect(order).toEqual([
      'first:/private',
      'gate:/private',
      'first:/login',
      'gate:/login',
      'last:/login',
    ])

    await act(async () => { await mount.unmount() })
  })

  it('返回 { to, search } 时带上查询串重定向', async () => {
    const gate = defineGuard({
      run: ({ access }) => (access === 'authenticated'
        ? { to: '/login', search: { redirect: '/private' } }
        : undefined),
    })

    window.history.replaceState({}, '', '/private')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      guards: [gate],
      routes: [
        defineRoute({ path: '/private', title: '私有', access: 'authenticated', component: pageOf('private') }),
        defineRoute({ path: '/login', title: '登录', component: pageOf('login') }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('login') })
    expect(decodeURIComponent(window.location.search)).toContain('redirect=/private')

    await act(async () => { await mount.unmount() })
  })

  it('重定向节点本身不执行守卫，跳到目标后按目标路由重新执行', async () => {
    const paths: string[] = []
    const record = defineGuard({ run: ({ path }) => { paths.push(path) } })

    window.history.replaceState({}, '', '/go')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      guards: [record],
      routes: [
        defineRoute({ path: '/go', title: '跳转', redirect: '/target' }),
        defineRoute({ path: '/target', title: '目标', component: pageOf('target') }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('target') })
    expect(paths).toEqual(['/target'])

    await act(async () => { await mount.unmount() })
  })

  it('守卫抛错进入错误槽：链上没声明 error 时用内核内置兜底页', async () => {
    const boom = defineGuard({
      run: () => { throw new Error('守卫炸了') },
    })

    window.history.replaceState({}, '', '/')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      guards: [boom],
      routes: [defineRoute({ path: '/', title: '首页', component: pageOf('home') })],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('页面渲染失败') })

    await act(async () => { await mount.unmount() })
  })
})
