import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { lazy } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineApp } from './define.js'
import { ErrorBoundary } from '../router/runtime/error-boundary.js'
import { mountApp } from './mount.js'
import { browserPlatform } from '../../builtin/platform/index.js'
import { defineRoute } from '../router/route.js'
import { useCore, useRouteMatch, useRoutePath } from '../router/runtime/context.js'
import { defineSearch, searchField } from '../router/search.js'

import type { ReactElement, ReactNode } from 'react'

function pageOf(content: string): () => ReactElement {
  return function Page(): ReactElement {
    return <main>{content}</main>
  }
}

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

describe('标准应用 ui 槽位', () => {
  it('search 解析失败时 match() 不抛错，并暴露 searchError 与完整参数', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return <section>{children}</section>
    }

    function ParentBoundary(): ReactElement {
      const view = useCore().router.match()
      return (
        <main>
          searchError:{String(view?.searchError !== undefined)}
          params:{JSON.stringify(view?.params)}
        </main>
      )
    }

    window.history.replaceState({}, '', '/lab/demo/child/7?fail=oops')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/lab/:scope',
                title: '实验台',
                component: Layout,
                error: ParentBoundary,
                children: [defineRoute({
                        path: 'child/:id',
                        title: '子页',
                        search: defineSearch({ fail: searchField.number() }),
                        component: pageOf('child'),
                    })],
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('searchError:true') })
    expect(container.textContent).toContain('"scope":"demo"')
    expect(container.textContent).toContain('"id":"7"')

    await act(async () => { await mount.unmount() })
  })

  it('节点没有声明 error 时冒泡到最近的祖先', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return <section>{children}</section>
    }

    function Boom(): ReactElement {
      throw new Error('叶子炸了')
    }

    function AncestorBoundary(): ReactElement {
      const view = useCore().router.match()
      return <main>ancestor-boundary:{view?.path}</main>
    }

    window.history.replaceState({}, '', '/layouts/boom')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/layouts',
                title: '布局',
                component: Layout,
                error: AncestorBoundary,
                children: [defineRoute({ path: 'boom', title: '出错', component: Boom })],
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('ancestor-boundary:/layouts/boom') })

    await act(async () => { await mount.unmount() })
  })

  it('整条链都没有 error 时用内核内置兜底页', async () => {
    function Boom(): ReactElement {
      throw new Error('根级炸了')
    }

    window.history.replaceState({}, '', '/boom')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/boom', title: '出错', component: Boom })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('页面渲染失败') })

    await act(async () => { await mount.unmount() })
  })

  it('未匹配路径使用内核内置 404', async () => {
    window.history.replaceState({}, '', '/missing')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: pageOf('home') })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('没有这个页面：/missing') })

    await act(async () => { await mount.unmount() })
  })

  it('节点自己声明的 error 优先于祖先声明', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return <section>{children}</section>
    }

    function Boom(): ReactElement {
      throw new Error('自己炸了')
    }

    function OwnBoundary({ error }: { readonly error: unknown }): ReactElement {
      return <main>own-boundary:{error instanceof Error ? error.message : String(error)}</main>
    }

    function AncestorBoundary(): ReactElement {
      return <main>ancestor-boundary</main>
    }

    window.history.replaceState({}, '', '/parent/child')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/parent',
                title: '父',
                component: Layout,
                error: AncestorBoundary,
                children: [defineRoute({
                        path: 'child',
                        title: '子',
                        component: Boom,
                        error: OwnBoundary,
                    })],
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('own-boundary:自己炸了') })
    expect(container.textContent).not.toContain('ancestor-boundary')

    await act(async () => { await mount.unmount() })
  })
})

describe('core 提供的基础能力', () => {
  it('路由节点用内置 Suspense 托管 React.lazy 页面', async () => {
    const LazyPage = lazy(async () => ({ default: () => <main>lazy-page</main> }))

    window.history.replaceState({}, '', '/lazy')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/lazy',
                title: '懒加载',
                component: LazyPage,
                loading: <span>loading</span>,
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('lazy-page') })

    await act(async () => { await mount.unmount() })
  })

  it('ErrorBoundary 渲染 fallback 并交出错误', async () => {
    function Boom(): ReactElement {
      throw new Error('区块炸了')
    }

    const container = document.createElement('div')
    render(
      <ErrorBoundary fallback={(error) => <main>caught:{error instanceof Error ? error.message : String(error)}</main>}>
        <Boom />
      </ErrorBoundary>,
      { container },
    )

    await waitFor(() => { expect(container.textContent).toBe('caught:区块炸了') })
  })
})

describe('core 运行时视图', () => {
  it('loader 定义省略 uses 时照常装配并把数据注入组件', async () => {
    function Loaded({ data }: { readonly data: string }): ReactElement {
      return <main>data:{data}</main>
    }

    window.history.replaceState({}, '', '/loaded')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/loaded',
                title: '已加载',
                loader: { load: () => 'ready' },
                component: Loaded,
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('data:ready') })

    await act(async () => { await mount.unmount() })
  })

  it('useRoutePath / useRouteMatch 跟随导航更新', async () => {
    function Detail(): ReactElement {
      const core = useCore()
      const path = useRoutePath()
      const match = useRouteMatch()
      return (
        <main>
          <span>path:{path}</span>
          <span>id:{String(match?.params.id)}</span>
          <span>access:{String(match?.access)}</span>
          <button onClick={() => { core.router.navigate('/items/2') }}>next</button>
        </main>
      )
    }

    window.history.replaceState({}, '', '/items/1')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/items/:id', title: '详情', access: 'item:read', component: Detail })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('path:/items/1') })
    expect(container.textContent).toContain('id:1')
    expect(container.textContent).toContain('access:item:read')

    fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    await waitFor(() => { expect(container.textContent).toContain('path:/items/2') })
    expect(container.textContent).toContain('id:2')

    await act(async () => { await mount.unmount() })
  })

  it('useCore().toaster 写进内核挂的全局 Toaster', async () => {
    function Page(): ReactElement {
      const core = useCore()
      return <main>page<button onClick={() => { core.toaster.success('已保存') }}>save</button></main>
    }

    window.history.replaceState({}, '', '/')
    const container = document.createElement('div')
    // sonner 把 toast 挂到 document.body，容器必须真正在文档里
    document.body.appendChild(container)
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
      },
    }), browserPlatform, { container, env: {} }))

    fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    await waitFor(() => { expect(document.body.textContent).toContain('已保存') })

    await act(async () => { await mount.unmount() })
    container.remove()
  })

  it('head 按 root → leaf 合并写入 document，未命中时恢复默认标题并清掉内核 meta', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return <section>{children}</section>
    }

    function Guide(): ReactElement {
      const core = useCore()
      return <main>guide<button onClick={() => { core.router.navigate('/missing') }}>leave</button></main>
    }

    window.history.replaceState({}, '', '/docs/guide')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/docs',
                title: '文档',
                head: {
                    title: '文档 · Demo',
                    description: '产品文档',
                    meta: [{ name: 'robots', content: 'noindex' }],
                },
                component: Layout,
                children: [defineRoute({
                        path: 'guide',
                        title: '指南',
                        head: {
                            title: '指南 · Demo',
                            meta: [
                                { property: 'og:title', content: '指南' },
                                { name: 'robots', content: 'index' },
                            ],
                        },
                        component: Guide,
                    })],
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(document.title).toBe('指南 · Demo') })
    const metaContent = (selector: string): string | null =>
      document.head.querySelector(selector)?.getAttribute('content') ?? null
    expect(metaContent('meta[data-web-route-head][name="description"]')).toBe('产品文档')
    expect(metaContent('meta[data-web-route-head][property="og:title"]')).toBe('指南')
    expect(metaContent('meta[data-web-route-head][name="robots"]')).toBe('index')

    fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    await waitFor(() => { expect(container.textContent).toContain('没有这个页面：/missing') })
    // 内核接管前的标题（jsdom 默认是空串）
    expect(document.title).toBe('')
    expect(document.head.querySelectorAll('meta[data-web-route-head]').length).toBe(0)

    await act(async () => { await mount.unmount() })
  })

  it('未声明 head.title 时不会用路由 title 覆盖应用标题', async () => {
    function Page(): ReactElement {
      return <main>plain</main>
    }

    document.title = 'Account Console'
    window.history.replaceState({}, '', '/plain')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/plain', title: 'routes.plain', component: Page })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('plain') })
    expect(document.title).toBe('Account Console')

    await act(async () => { await mount.unmount() })
    document.title = ''
  })

  it('首屏 loader 失败记进 startupErrors，页面照常渲染错误边界', async () => {
    window.history.replaceState({}, '', '/')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/',
                title: '首页',
                component: pageOf('home'),
                loader: () => { throw new Error('首屏取数失败'); },
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('页面渲染失败') })
    expect(mount.handle.startupErrors).toHaveLength(1)
    expect(String((mount.handle.startupErrors[0] as Error).message)).toContain('首屏取数失败')

    await act(async () => { await mount.unmount() })
  })
})
