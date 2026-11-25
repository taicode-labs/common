import { act, waitFor } from '@testing-library/react'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineRoute, defineWebApp, defineWebShell } from './app.js'
import { defineWebModule } from './define.js'
import { mountWebApp } from './mount.js'

import type { WebAppRoute, WebPage } from './app.js'
import type { WebLayoutProps, WebShellProps } from './router.js'
import type { ReactNode } from 'react'

function pageOf(name: string, content: string): WebPage {
  return defineWebModule('react:page', {
    name,
    create: () => () => createElement('main', null, content),
  })
}

function route(path: string, page: WebPage, title = path): WebAppRoute {
  return defineRoute({ path, title, page })
}

beforeEach(() => { window.location.hash = '' })
afterEach(() => { window.location.hash = '' })

describe('mountWebApp', () => {
  it('挂载内置根应用，卸载时逆拓扑序释放模块', async () => {
    const seen: string[] = []
    const home = defineWebModule('react:page', {
      name: 'home',
      create: () => () => createElement('main', null, 'hello web module'),
      dispose: () => { seen.push('dispose home') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({ routes: [route('/', home)] }), { container, env: {} }))

    expect(container.textContent).toBe('hello web module')

    await act(async () => { await mount.unmount() })

    expect(container.textContent).toBe('')
    expect(seen).toEqual(['dispose home'])
  })

  it('shell 接收 router 与页面内容，负责布局和导航', async () => {
    const home = pageOf('home', 'shell content')
    function Shell(params: WebShellProps) {
      const { router: current, children } = params
      return (
        <div>
          <nav>{current.routes.map((item) => item.title).join(' / ')}</nav>
          {children}
        </div>
      )
    }

    const container = document.createElement('div')
    const shell = defineWebShell({ create: () => Shell })
    const mount = await act(async () => mountWebApp(defineWebApp({ routes: [route('/', home, '首页')], shell }), { container, env: {} }))

    expect(container.textContent).toBe('首页shell content')

    await act(async () => { await mount.unmount() })
  })

  it('shell 通过 uses 拿到 service，并在渲染前完成 init', async () => {
    let seen: unknown
    const settings = defineWebModule('service', {
      name: 'settings',
      create: () => ({ title: 'created' }),
      init: (value) => { value.title = 'ready' },
    })
    const home = pageOf('home', 'page')
    const shell = defineWebShell({
      uses: [settings],
      create: ({ services }) => {
        seen = services.settings
        return function Layout(params: WebShellProps) {
          return createElement('div', null, `[${services.settings.title}]`, params.children)
        }
      },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({ services: [settings], routes: [route('/', home)], shell }), { container, env: {} }))

    expect(seen).toBe(mount.handle.get(settings))
    expect(container.textContent).toBe('[ready]page')

    await act(async () => { await mount.unmount() })
  })

  it('路由的 layout 包住页面内容', async () => {
    const home = pageOf('home', 'content')
    function Layout(params: WebLayoutProps): ReactNode {
      return <section data-layout="app"><header>chrome</header>{params.children}</section>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({
      routes: [defineRoute({ path: '/', title: '首页', page: home, layout: Layout })],
    }), { container, env: {} }))

    expect(container.querySelector('[data-layout="app"]')?.textContent).toBe('chromecontent')

    await act(async () => { await mount.unmount() })
  })

  it('共享同一 layout 的路由切换时保留 layout 状态', async () => {
    const home = pageOf('home', 'home')
    const about = pageOf('about', 'about')
    function Layout(params: WebLayoutProps): ReactNode {
      const [count, setCount] = useState(0)
      return (
        <div>
          <button type="button" onClick={() => { setCount((value) => value + 1) }}>layout:{count}</button>
          {params.children}
        </div>
      )
    }

    window.location.hash = '/'
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({
      routes: [
        defineRoute({ path: '/', title: '首页', page: home, layout: Layout }),
        defineRoute({ path: '/about', title: '关于', page: about, layout: Layout }),
      ],
    }), { container, env: {} }))

    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('layout:1')

    await act(async () => {
      window.location.hash = '/about'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await waitFor(() => { expect(container.textContent).toContain('about') })
    expect(container.textContent).toContain('layout:1')

    await act(async () => { await mount.unmount() })
  })

  it('切换到不同 layout 时重新挂载，状态不共享', async () => {
    const home = pageOf('home', 'home')
    const about = pageOf('about', 'about')
    function FirstLayout(params: WebLayoutProps): ReactNode {
      const [count, setCount] = useState(0)
      return (
        <div>
          <button type="button" onClick={() => { setCount((value) => value + 1) }}>first:{count}</button>
          {params.children}
        </div>
      )
    }
    function SecondLayout(params: WebLayoutProps): ReactNode {
      return <div>second:{params.children}</div>
    }

    window.location.hash = '/'
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({
      routes: [
        defineRoute({ path: '/', title: '首页', page: home, layout: FirstLayout }),
        defineRoute({ path: '/about', title: '关于', page: about, layout: SecondLayout }),
      ],
    }), { container, env: {} }))

    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('first:1')

    await act(async () => {
      window.location.hash = '/about'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await waitFor(() => { expect(container.textContent).toBe('second:about') })
    expect(container.textContent).not.toContain('first:')

    await act(async () => { await mount.unmount() })
  })

  it('路由懒加载在首次访问时创建页面模块，并注入 service', async () => {
    let created = 0
    const disposed: string[] = []
    const settings = defineWebModule('service', {
      name: 'settings',
      create: () => ({ title: 'lazy' }),
    })
    const home = pageOf('home', 'home')
    const about = defineWebModule('react:page', {
      name: 'about',
      uses: [settings],
      create: ({ services }) => {
        created += 1
        return () => createElement('main', null, `about:${services.settings.title}`)
      },
      dispose: () => { disposed.push('about') },
    })

    const app = defineWebApp({
      services: [settings],
      routes: [
        route('/', home),
        defineRoute({ path: '/about', title: '关于', page: () => Promise.resolve(about) }),
      ],
    })

    window.location.hash = '/about'
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(app, { container, env: {} }))

    await act(async () => {
      await waitFor(() => { expect(container.textContent).toBe('about:lazy') })
    })
    expect(created).toBe(1)

    await act(async () => { await mount.unmount() })
    expect(disposed).toEqual(['about'])
  })

  it('懒加载页面加载期间 layout 保持挂载', async () => {
    let resolvePage: (page: WebPage) => void = () => {}
    const home = pageOf('home', 'home')
    const about = pageOf('about', 'about')
    function Layout(params: WebLayoutProps): ReactNode {
      return <div data-layout="app">{params.children}</div>
    }

    window.location.hash = '/about'
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({
      routes: [
        defineRoute({ path: '/', title: '首页', page: home, layout: Layout }),
        defineRoute({
          path: '/about',
          title: '关于',
          layout: Layout,
          page: () => new Promise<WebPage>((resolve) => { resolvePage = resolve }),
        }),
      ],
    }), { container, env: {} }))

    expect(container.querySelector('[data-layout="app"]')).not.toBeNull()
    expect(container.textContent).toBe('加载中…')

    await act(async () => { resolvePage(about) })
    await waitFor(() => { expect(container.textContent).toBe('about') })

    await act(async () => { await mount.unmount() })
  })

  it('懒加载页面引用的 service 未登记时，页面渲染失败', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const settings = defineWebModule('service', { name: 'settings', create: () => ({ title: 'missing' }) })
    const home = pageOf('home', 'home')
    const about = defineWebModule('react:page', {
      name: 'about',
      uses: [settings],
      create: () => () => createElement('main', null, 'about'),
    })

    window.location.hash = '/about'
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({
      routes: [
        route('/', home),
        defineRoute({ path: '/about', title: '关于', page: () => Promise.resolve(about) }),
      ],
    }), { container, env: {} }))

    await act(async () => {
      await waitFor(() => { expect(container.textContent).toBe('页面渲染失败') })
    })

    await act(async () => { await mount.unmount() })
    spy.mockRestore()
  })

  it('update 用新定义原地重装配，并释放旧模块', async () => {
    const disposed: string[] = []
    const version = (text: string) => defineWebModule('react:page', {
      name: 'home',
      create: () => () => createElement('main', null, text),
      dispose: () => { disposed.push(text) },
    })
    const first = version('v1')
    const second = version('v2')

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({ routes: [route('/', first)] }), { container, env: {} }))
    expect(container.textContent).toBe('v1')

    await act(async () => mount.update(defineWebApp({ routes: [route('/', second)] })))

    expect(container.textContent).toBe('v2')
    expect(disposed).toEqual(['v1'])
    expect(mount.handle.get(second)).toBeTypeOf('function')
    expect(() => mount.handle.get(first)).toThrow('不在本次装配里')

    await act(async () => { await mount.unmount() })
    expect(container.textContent).toBe('')
    expect(disposed).toEqual(['v1', 'v2'])
  })

  it('update 失败时保留旧应用继续运行', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const home = pageOf('home', 'v1')
    const broken = defineWebModule('react:page', {
      name: 'broken',
      create: () => { throw new Error('boom') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({ routes: [route('/', home)] }), { container, env: {} }))

    await act(async () => {
      await expect(mount.update(defineWebApp({ routes: [route('/', home), route('/broken', broken)] }))).rejects.toThrow('boom')
    })

    expect(container.textContent).toBe('v1')
    expect(mount.handle.get(home)).toBeTypeOf('function')

    await act(async () => { await mount.unmount() })
    spy.mockRestore()
  })

  it('update 沿用身份未变的模块实例，service 状态与 create 次数都保留', async () => {
    let creates = 0
    const settings = defineWebModule('service', {
      name: 'settings',
      create: () => {
        creates += 1
        return { count: 0 }
      },
    })
    const home = pageOf('home', 'v1')
    const nextHome = pageOf('home', 'v2')

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({
      services: [settings],
      routes: [route('/', home)],
    }), { container, env: {} }))

    const first = mount.handle.get(settings)
    first.count = 7

    await act(async () => mount.update(defineWebApp({
      services: [settings],
      routes: [route('/', nextHome)],
    })))

    expect(mount.handle.get(settings)).toBe(first)
    expect(mount.handle.get(settings).count).toBe(7)
    expect(creates).toBe(1)
    expect(container.textContent).toBe('v2')

    await act(async () => { await mount.unmount() })
  })

  it('update 保留 shell 与 layout 的 state', async () => {
    function Layout(params: WebLayoutProps): ReactNode {
      const [count, setCount] = useState(0)
      return (
        <div>
          <button type="button" onClick={() => { setCount((value) => value + 1) }}>layout:{count}</button>
          {params.children}
        </div>
      )
    }

    const shell = defineWebShell({
      create: () => function Shell(params: WebShellProps) {
        return <section data-shell="app">{params.children}</section>
      },
    })
    const home = pageOf('home', 'v1')
    const nextHome = pageOf('home', 'v2')
    const routes = (page: WebPage): readonly WebAppRoute[] => [
      defineRoute({ path: '/', title: '首页', page, layout: Layout }),
    ]

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({ routes: routes(home), shell }), { container, env: {} }))

    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('layout:1')

    await act(async () => mount.update(defineWebApp({ routes: routes(nextHome), shell })))

    expect(container.querySelector('[data-shell="app"]')).not.toBeNull()
    expect(container.textContent).toContain('layout:1')
    expect(container.textContent).toContain('v2')

    await act(async () => { await mount.unmount() })
  })

  it('重复 unmount 无副作用', async () => {
    const seen: string[] = []
    const home = defineWebModule('react:page', {
      name: 'home',
      create: () => () => createElement('div'),
      dispose: () => { seen.push('dispose home') },
    })

    const mount = await act(async () => mountWebApp(defineWebApp({ routes: [route('/', home)] }), { container: document.createElement('div'), env: {} }))

    await act(async () => { await mount.unmount() })
    await mount.unmount()

    expect(seen).toEqual(['dispose home'])
  })

  it('没有 routes 时拒绝挂载', async () => {
    const service = defineWebModule('service', { name: 'service', create: () => 1 })
    const container = document.createElement('div')

    await expect(mountWebApp(defineWebApp({ services: [service] }), { container, env: {} })).rejects.toThrow('mountWebApp 需要 routes')
    expect(container.innerHTML).toBe('')
  })

  it('startWebApp 失败时不建立根、容器保持为空', async () => {
    const broken = defineWebModule('react:page', {
      name: 'broken',
      create: () => { throw new Error('boom') },
    })

    const container = document.createElement('div')

    await expect(mountWebApp(defineWebApp({ routes: [route('/', broken)] }), { container, env: {} })).rejects.toThrow('react:page:broken 的 create 失败：boom')
    expect(container.innerHTML).toBe('')
  })
})
