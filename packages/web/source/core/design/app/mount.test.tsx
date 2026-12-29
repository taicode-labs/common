import { act, waitFor } from '@testing-library/react'
import { createElement, lazy, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { startApp } from './boot/assemble.js'
import { defineApp } from './define.js'
import { defineModule } from '../unit/define.js'
import { logger } from '../../builtin/logger/index.js'
import { mountApp } from './mount.js'
import { browserPlatform } from '../../builtin/platform/index.js'
import { defineRoute } from '../router/route.js'
import { useCore } from '../router/runtime/context.js'
import { defineSearch, searchField } from '../router/search.js'

import type { App } from './define.js'
import type { AppRoute, RouteComponentProps } from '../router/route.js'
import type { ReactElement, ReactNode } from 'react'

function pageOf(content: string): () => ReactElement {
  return function Page(): ReactElement {
    return createElement('main', null, content)
  }
}

function route(path: string, component: () => ReactElement, title = path): AppRoute {
  return defineRoute({ path, title, component })
}

beforeEach(() => {
  window.history.replaceState({}, '', '/')
  // 错误日志是应用级单例，避免上一个用例的错误触发下一个用例的下载浮层
  logger.clear()
})
afterEach(() => { window.history.replaceState({}, '', '/') })

describe('mountApp', () => {
  it('挂载内置根应用，卸载时逆拓扑序释放模块', async () => {
    const seen: string[] = []
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({}),
      dispose: () => { seen.push('dispose settings') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('hello web module'))],
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('hello web module')

    await act(async () => { await mount.unmount() })

    expect(container.textContent).toBe('')
    expect(seen).toEqual(['dispose settings'])
  })

  it('布局路由通过统一 context 读取 router，并接收页面内容', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      const { router: current } = useCore()
      return (
        <div>
          <nav>{current.routes.map((item) => item.title).join(' / ')}</nav>
          {children}
        </div>
      )
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/',
          component: Layout,
          children: [route('', pageOf('layout content'), '首页')],
        })],
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('首页layout content')

    await act(async () => { await mount.unmount() })
  })

  it('布局路由通过统一 context 读取 service，并在渲染前完成 init', async () => {
    let seen: unknown
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({ title: 'created' }),
      init: (value) => { value.title = 'ready' },
    })
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      const services = useCore().services as { readonly settings: { readonly title: string } }
      seen = services.settings
      return createElement('div', null, `[${services.settings.title}]`, children)
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [defineRoute({
          path: '/',
          component: Layout,
          children: [route('', pageOf('page'), '首页')],
        })],
      },
    }), browserPlatform, { container, env: {} }))

    expect(seen).toBe(mount.handle.get(settings))
    expect(container.textContent).toBe('[ready]page')

    await act(async () => { await mount.unmount() })
  })

  it('ready 在首次提交后执行，不阻塞首屏', async () => {
    const stages: string[] = []
    let releaseReady: () => void = () => {}
    const settings = defineModule('service', {
      name: 'settings',
      create: () => {
        stages.push('create')
        return { title: 'ready' }
      },
      init: () => { stages.push('init') },
      ready: () => new Promise<void>((resolve) => {
        stages.push('ready')
        releaseReady = resolve
      }),
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('first paint'))],
      },
    }), browserPlatform, { container, env: {} }))

    // ready 还没结束，首屏已经渲染
    expect(container.textContent).toBe('first paint')
    expect(stages).toEqual(['create', 'init', 'ready'])

    await act(async () => {
      releaseReady()
      await mount.handle.ready
    })
    expect(mount.handle.readyErrors).toEqual([])

    await act(async () => { await mount.unmount() })
  })

  it('ready 失败记入 readyErrors，不打断应用与其余模块', async () => {
    const seen: string[] = []
    const broken = defineModule('service', {
      name: 'broken',
      create: () => ({}),
      ready: () => { throw new Error('warmup down') },
    })
    const healthy = defineModule('service', {
      name: 'healthy',
      create: () => ({}),
      ready: () => { seen.push('healthy') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [broken, healthy],
        routes: [route('/', pageOf('still here'))],
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => { await mount.handle.ready })

    expect(container.textContent).toBe('still here')
    expect(seen).toEqual(['healthy'])
    expect(mount.handle.readyErrors).toHaveLength(1)
    expect((mount.handle.readyErrors[0] as Error).message).toContain('service:broken 的 ready 失败：warmup down')

    await act(async () => { await mount.unmount() })
  })

  it('ready 按依赖顺序执行', async () => {
    const order: string[] = []
    const first = defineModule('service', {
      name: 'first',
      create: () => ({}),
      ready: async () => {
        await Promise.resolve()
        order.push('first')
      },
    })
    const second = defineModule('service', {
      name: 'second',
      uses: [first],
      create: () => ({}),
      ready: () => { order.push('second') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [first, second],
        routes: [route('/', pageOf('home'))],
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => { await mount.handle.ready })
    expect(order).toEqual(['first', 'second'])

    await act(async () => { await mount.unmount() })
  })

  it('HMR 沿用的模块不重复执行 ready，新模块照常执行', async () => {
    let ready = 0
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({}),
      ready: () => { ready += 1 },
    })
    const added = defineModule('service', {
      name: 'added',
      create: () => ({}),
      ready: () => { ready += 1 },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('v1'))],
      },
    }), browserPlatform, { container, env: {} }))
    await act(async () => { await mount.handle.ready })
    expect(ready).toBe(1)

    await act(async () => mount.update(defineApp({
      modules: {
        services: [settings, added],
        routes: [route('/', pageOf('v2'))],
      },
    })))
    await act(async () => { await mount.handle.ready })

    expect(container.textContent).toBe('v2')
    expect(ready).toBe(2)

    await act(async () => { await mount.unmount() })
  })

  it('没有路由时装配完成即执行 ready；未挂载的装配在释放时结算', async () => {
    const headlessReady = vi.fn()
    const headless = defineModule('service', {
      name: 'headless',
      create: () => ({}),
      ready: headlessReady,
    })

    const first = await startApp(defineApp({
      modules: {
        services: [headless],
      },
    }), browserPlatform, { env: {} })
    await first.ready
    expect(headlessReady).toHaveBeenCalledTimes(1)
    await first.dispose()

    const mountedReady = vi.fn()
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({}),
      ready: mountedReady,
    })
    const second = await startApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('home'))],
      },
    }), browserPlatform, { env: {} })

    const settled = vi.fn()
    void second.ready.then(settled)
    await Promise.resolve()
    expect(settled).not.toHaveBeenCalled()
    expect(mountedReady).not.toHaveBeenCalled()

    await second.dispose()
    expect(settled).toHaveBeenCalledTimes(1)
    expect(mountedReady).not.toHaveBeenCalled()
  })

  it('路由组件按 props 拿到 params / search / data，并通过 useCore 取 service', async () => {
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({ title: 'hello' }),
    })
    const schema = defineSearch({ page: searchField.number({ default: 1 }) })
    type DetailApp = App<object, [], [], [typeof settings]>

    function Detail({ params, search, data }: RouteComponentProps<'/items/:id', { page: number }, { label: string }>): ReactElement {
      const current = useCore<DetailApp>().services.settings
      return <main>{params.id}:{search.page}:{data.label}:{current.title}</main>
    }

    window.history.replaceState({}, '', '/items/42?page=2')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [defineRoute({
                path: '/items/:id',
                title: '详情',
                search: schema,
                loader: ({ params, search }) => ({ label: `${params.id}-${search.page}` }),
                component: Detail,
            })],
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('42:2:42-2:hello')

    await act(async () => { await mount.unmount() })
  })

  it('有 children 的页面节点把子路由内容包在内部', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return <section data-layout="app"><header>chrome</header>{children}</section>
    }

    window.history.replaceState({}, '', '/layouts/a')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/layouts',
                title: '布局',
                component: Layout,
                children: [defineRoute({ path: 'a', title: '页面', component: pageOf('content') })],
            })],
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.querySelector('[data-layout="app"]')?.textContent).toBe('chromecontent')

    await act(async () => { await mount.unmount() })
  })

  it('共享父节点的路由切换时保留父节点状态', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      const [count, setCount] = useState(0)
      return (
        <div>
          <button type="button" onClick={() => { setCount((value) => value + 1) }}>layout:{count}</button>
          {children}
        </div>
      )
    }

    window.history.replaceState({}, '', '/layouts/a')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
                path: '/layouts',
                title: '布局',
                component: Layout,
                children: [
                    defineRoute({ path: 'a', title: '一', component: pageOf('first') }),
                    defineRoute({ path: 'b', title: '二', component: pageOf('second') }),
                ],
            })],
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('layout:1')

    await act(async () => {
      window.history.replaceState({}, '', '/layouts/b')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await waitFor(() => { expect(container.textContent).toContain('second') })
    expect(container.textContent).toContain('layout:1')

    await act(async () => { await mount.unmount() })
  })

  it('切换到不同页面节点时重新挂载，状态不共享', async () => {
    function FirstPage(): ReactElement {
      const [count, setCount] = useState(0)
      return (
        <div>
          <button type="button" onClick={() => { setCount((value) => value + 1) }}>first:{count}</button>
          first-content
        </div>
      )
    }

    window.history.replaceState({}, '', '/first')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({ path: '/first', title: '一', component: FirstPage }),
            defineRoute({ path: '/second', title: '二', component: pageOf('second') }),
        ],
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('first:1')

    await act(async () => {
      window.history.replaceState({}, '', '/second')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await waitFor(() => { expect(container.textContent).toBe('second') })
    expect(container.textContent).not.toContain('first:')

    await act(async () => { await mount.unmount() })
  })

  it('路由懒加载在首次访问时加载组件，并通过 useCore 取 service', async () => {
    let loaded = 0
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({ title: 'lazy' }),
    })

    type AboutApp = App<object, [], [], [typeof settings]>

    function About(): ReactElement {
      const current = useCore<AboutApp>().services.settings
      return <main>about:{current.title}</main>
    }
    const AboutLazy = lazy(async () => {
      loaded += 1
      return { default: About }
    })

    const app = defineApp({
      modules: {
        services: [settings],
        routes: [
            route('/', pageOf('home')),
            defineRoute({ path: '/about', title: '关于', component: AboutLazy }),
        ],
      },
    })

    window.history.replaceState({}, '', '/about')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(app, browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toBe('about:lazy') })
    expect(loaded).toBe(1)

    await act(async () => { await mount.unmount() })
  })

  it('懒加载组件加载期间父节点保持挂载', async () => {
    let resolveComponent: (module: { default: () => ReactElement }) => void = () => {}
    const AboutLazy = lazy(() => new Promise<{ default: () => ReactElement }>((resolve) => { resolveComponent = resolve }))
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return <div data-layout="app">{children}</div>
    }

    window.history.replaceState({}, '', '/layouts/lazy')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({ path: '/', title: '首页', component: pageOf('home') }),
            defineRoute({
                path: '/layouts',
                title: '布局',
                component: Layout,
                children: [defineRoute({ path: 'lazy', title: '懒加载', component: AboutLazy })],
            }),
        ],
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.querySelector('[data-layout="app"]')).not.toBeNull()
    expect(container.textContent).toBe('加载中…')

    await act(async () => {
      resolveComponent({ default: pageOf('about') })
    })
    await waitFor(() => { expect(container.textContent).toBe('about') })

    await act(async () => { await mount.unmount() })
  })

  it('组件读取未装配的 service 时展示路由错误视图', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const settings = defineModule('service', { name: 'settings', create: () => ({ title: 'missing' }) })
    expect(settings).toBeDefined()
    type MissingApp = App<object, [], [], [typeof settings]>

    function About(): ReactElement {
      // 类型上声明了 settings，但本次装配没有登记它：运行期取到 undefined，渲染进入错误边界。
      const current = useCore<MissingApp>().services.settings
      return <main>about:{current.title}</main>
    }
    const AboutLazy = lazy(async () => ({ default: About }))

    window.history.replaceState({}, '', '/about')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            route('/', pageOf('home')),
            defineRoute({ path: '/about', title: '关于', component: AboutLazy }),
        ],
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toBe('页面渲染失败') })

    await act(async () => { await mount.unmount() })
    spy.mockRestore()
  })

  it('update 用新定义原地重装配，并释放旧模块', async () => {
    const disposed: string[] = []
    const version = (text: string) => defineModule('service', {
      name: 'settings',
      create: () => ({ title: text }),
      dispose: () => { disposed.push(text) },
    })
    const first = version('v1')
    const second = version('v2')

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [first],
        routes: [route('/', pageOf('v1'))],
      },
    }), browserPlatform, { container, env: {} }))
    expect(container.textContent).toBe('v1')

    await act(async () => mount.update(defineApp({
      modules: {
        services: [second],
        routes: [route('/', pageOf('v2'))],
      },
    })))

    expect(container.textContent).toBe('v2')
    expect(disposed).toEqual(['v1'])
    expect(mount.handle.get(second)).toEqual({ title: 'v2' })
    expect(() => mount.handle.get(first)).toThrow('不在本次装配里')

    await act(async () => { await mount.unmount() })
    expect(container.textContent).toBe('')
    expect(disposed).toEqual(['v1', 'v2'])
  })

  it('update 失败时保留旧应用继续运行', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const settings = defineModule('service', { name: 'settings', create: () => ({ title: 'v1' }) })
    const broken = defineModule('service', {
      name: 'broken',
      create: () => { throw new Error('boom') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('v1'))],
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => {
      await expect(mount.update(defineApp({
        modules: {
          services: [settings, broken],
          routes: [route('/', pageOf('v1'))],
        },
      }))).rejects.toThrow('boom')
    })

    expect(container.textContent).toBe('v1')
    expect(mount.handle.get(settings)).toEqual({ title: 'v1' })

    await act(async () => { await mount.unmount() })
    spy.mockRestore()
  })

  it('update 沿用身份未变的模块实例，service 状态与 create 次数都保留', async () => {
    let creates = 0
    const settings = defineModule('service', {
      name: 'settings',
      create: () => {
        creates += 1
        return { count: 0 }
      },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('v1'))],
      },
    }), browserPlatform, { container, env: {} }))

    const first = mount.handle.get(settings)
    first.count = 7

    await act(async () => mount.update(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('v2'))],
      },
    })))

    expect(mount.handle.get(settings)).toBe(first)
    expect(mount.handle.get(settings).count).toBe(7)
    expect(creates).toBe(1)
    expect(container.textContent).toBe('v2')

    await act(async () => { await mount.unmount() })
  })

  it('update 保留布局与父页面节点的 state', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      const [count, setCount] = useState(0)
      return (
        <div data-layout="app">
          <button type="button" onClick={() => { setCount((value) => value + 1) }}>layout:{count}</button>
          {children}
        </div>
      )
    }
    const routes = (page: () => ReactElement): readonly AppRoute[] => [defineRoute({
      path: '/layouts',
      title: '布局',
      component: Layout,
      children: [defineRoute({ path: 'a', title: '页面', component: page })],
    })]

    window.history.replaceState({}, '', '/layouts/a')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: routes(pageOf('v1')),
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('layout:1')

    await act(async () => mount.update(defineApp({
      modules: {
        routes: routes(pageOf('v2')),
      },
    })))

    expect(container.querySelector('[data-layout="app"]')).not.toBeNull()
    expect(container.textContent).toContain('layout:1')
    expect(container.textContent).toContain('v2')

    await act(async () => { await mount.unmount() })
  })

  it('重复 unmount 无副作用', async () => {
    const seen: string[] = []
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({}),
      dispose: () => { seen.push('dispose settings') },
    })

    const mount = await act(async () => mountApp(defineApp({
      modules: {
        services: [settings],
        routes: [route('/', pageOf('home'))],
      },
    }), browserPlatform, { container: document.createElement('div'), env: {} }))

    await act(async () => { await mount.unmount() })
    await mount.unmount()

    expect(seen).toEqual(['dispose settings'])
  })

  it('没有 routes 时拒绝挂载', async () => {
    const service = defineModule('service', { name: 'service', create: () => 1 })
    const container = document.createElement('div')

    await expect(mountApp(defineApp({
      modules: {
        services: [service],
      },
    }), browserPlatform, { container, env: {} })).rejects.toThrow('mountApp 需要 routes')
    expect(container.innerHTML).toBe('')
  })

  it('startApp 失败时不建立根、容器保持为空', async () => {
    const broken = defineModule('service', {
      name: 'broken',
      create: () => { throw new Error('boom') },
    })

    const container = document.createElement('div')

    await expect(mountApp(defineApp({
      modules: {
        services: [broken],
        routes: [route('/', pageOf('home'))],
      },
    }), browserPlatform, { container, env: {} })).rejects.toThrow('service:broken 的 create 失败：boom')
    expect(container.innerHTML).toBe('')
  })
})
