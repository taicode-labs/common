import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineApp } from '../../app/define.js'
import { logger } from '../../../builtin/logger/index.js'
import { Link, useNavigate } from './navigation.js'
import { mountApp as mountRuntime } from '../../app/mount.js'
import { browserPlatform } from '../../../builtin/platform/index.js'
import { defineRoute } from '../route.js'
import { useCore } from './context.js'
import { defineSearch, searchField } from '../search.js'

import type { AppMount } from '../../app/mount.js'
import type { Router } from '../define.js'
import type { ReactElement } from 'react'

const schema = defineSearch({
  page: searchField.number({ default: 1 }),
  keyword: searchField.string({ optional: true }),
})

let captured: Router | undefined

function Home(): ReactElement {
  captured = useCore().router
  return (
    <main>
      <Link<typeof routes> to="/events/:id" params={{ id: '7' }} search={{ page: 3, keyword: undefined }}>打开</Link>
      <Link<typeof routes> to="/events/:id" params={{ id: '8' }} target="_blank">新窗口</Link>
      <Link<typeof routes> to="/events/:id" params={{ id: '9' }} replace>替换</Link>
      <Link<typeof routes> to="/events/:id" params={{ id: '11' }} onClick={(event) => { event.preventDefault() }}>取消</Link>
      <NavigateButton />
    </main>
  )
}

function NavigateButton(): ReactElement {
  const navigate = useNavigate<typeof routes>()
  return <button type="button" onClick={() => { navigate({ to: '/events/:id', params: { id: '10' } }) }}>命令式</button>
}

function DetailPage({ updateSearch }: { readonly updateSearch: (patch: { readonly keyword?: string }) => void }): ReactElement {
  return (
    <main>
      detail
      <button
        type="button"
        onClick={() => { updateSearch({ keyword: '替换后' }) }}
      >
        更新筛选
      </button>
    </main>
  )
}

const routes = [
  defineRoute({ path: '/', title: '首页', component: Home }),
  defineRoute({ path: '/events/:id', title: '详情', search: schema, component: DetailPage }),
  defineRoute({ path: '/team/:name?', title: '团队', component: () => <main>team</main> }),
]

async function mountApp(): Promise<{ container: HTMLDivElement; mount: AppMount }> {
  window.history.replaceState({}, '', '/')
  const container = document.createElement('div')
  const mount = await act(async () => mountRuntime(defineApp({
    modules: {
      routes,
    },
  }), browserPlatform, { container, env: {} }))
  return { container, mount }
}

function click(element: Element, init: MouseEventInit = {}): void {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }))
}

beforeEach(() => {
  window.history.replaceState({}, '', '/')
  captured = undefined
  logger.clear()
})

afterEach(async () => {
  // 引擎的导航提交可能落在宏任务里：先让它落地，再把地址复位，避免串到下一个用例
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  window.history.replaceState({}, '', '/')
})

describe('router.href', () => {
  it('填充路径参数、按 schema 序列化 search 并带上锚点', async () => {
    const { mount } = await mountApp()

    expect(captured?.href('/events/:id', { params: { id: 42 }, search: { page: 2 } })).toBe('/events/42?page=2')
    expect(captured?.href('/events/:id', { params: { id: 42 }, search: { page: 1 } })).toBe('/events/42')
    expect(captured?.href('/events/:id', { params: { id: 42 }, search: { keyword: 'a b' } })).toBe('/events/42?keyword=a+b')
    expect(captured?.href('/events/:id', { params: { id: 42 }, hash: '#section' })).toBe('/events/42#section')
    expect(captured?.href('/')).toBe('/')
    expect(captured?.href('/team/:name?')).toBe('/team')
    expect(captured?.href('/team/:name?', { params: { name: 'core' } })).toBe('/team/core')

    await act(async () => { await mount.unmount() })
  })

  it('缺少必填参数时报错', async () => {
    const { mount } = await mountApp()

    expect(() => captured?.href('/events/:id')).toThrow('缺少必填参数 "id"')

    await act(async () => { await mount.unmount() })
  })

  it('Link 生成不带 # 的地址', async () => {
    const { container, mount } = await mountApp()
    const [open] = anchorsOf(container)

    expect(open?.getAttribute('href')).toBe('/events/7?page=3')

    await act(async () => { await mount.unmount() })
  })
})

describe('router.match', () => {
  it('同一地址下引用稳定，并暴露 pattern / href / leaf', async () => {
    const { mount } = await mountApp()

    const first = captured?.match()
    expect(first).toMatchObject({
      kind: 'page',
      path: '/',
      pattern: '/',
      href: '/',
    })
    expect(captured?.match()).toBe(first)

    await act(async () => {
      captured?.navigate('/events/:id', { params: { id: '7' }, search: { page: 2 }, hash: 'section' })
    })
    await waitFor(() => { expect(window.location.pathname).toBe('/events/7') })

    const next = captured?.match()
    expect(next).not.toBe(first)
    expect(next).toMatchObject({
      kind: 'page',
      path: '/events/7',
      pattern: '/events/:id',
      href: '/events/7?page=2#section',
      leaf: { path: '/events/:id' },
    })
    expect(captured?.match()).toBe(next)

    await act(async () => { await mount.unmount() })
  })
})

function anchorsOf(container: Element): HTMLAnchorElement[] {
  return [...container.querySelectorAll('a')]
}

describe('Link', () => {
  it('按 history 模式渲染 href', async () => {
    const { container, mount } = await mountApp()

    expect(anchorsOf(container).map((link) => link.getAttribute('href')))
      .toEqual(['/events/7?page=3', '/events/8', '/events/9', '/events/11'])

    await act(async () => { await mount.unmount() })
  })

  it('普通左键点击走内核导航并透传参数', async () => {
    const { container, mount } = await mountApp()
    const [open] = anchorsOf(container)
    const spy = vi.spyOn(captured as Router, 'navigate')

    await act(async () => { click(open as Element) })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('/events/:id', {
      params: { id: '7' },
      search: { page: 3, keyword: undefined },
      hash: undefined,
      replace: false,
    })
    expect(container.textContent).toBe('detail更新筛选')

    await act(async () => { await mount.unmount() })
  })

  it('replace 目标把替换标记透传给内核', async () => {
    const { container, mount } = await mountApp()
    const replace = anchorsOf(container)[2]
    const spy = vi.spyOn(captured as Router, 'navigate')

    await act(async () => { click(replace as Element) })
    expect(spy).toHaveBeenCalledWith('/events/:id', {
      params: { id: '9' },
      search: undefined,
      hash: undefined,
      replace: true,
    })
    await waitFor(() => { expect(window.location.pathname).toBe('/events/9') })

    await act(async () => { await mount.unmount() })
  })

  it('修饰键、target 与 preventDefault 不触发内核导航', async () => {
    const { container, mount } = await mountApp()
    const [open, blank, , blocked] = anchorsOf(container)
    const spy = vi.spyOn(captured as Router, 'navigate')

    click(open as Element, { metaKey: true })
    click(open as Element, { ctrlKey: true })
    click(open as Element, { button: 1 })
    click(blank as Element)
    click(blocked as Element)
    expect(spy).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/')

    await act(async () => { await mount.unmount() })
  })
})

describe('navigate 携带 search', () => {
  it('查询串带 `?` 写进地址，不会被并进 pathname', async () => {
    const { mount } = await mountApp()

    await act(async () => {
      captured?.navigate('/events/:id', { params: { id: 12 }, search: { page: 2, keyword: 'x' } })
    })
    await waitFor(() => { expect(`${window.location.pathname}${window.location.search}`).toBe('/events/12?page=2&keyword=x') })

    await act(async () => { await mount.unmount() })
  })
})

describe('updateSearch', () => {
  it('路由组件拿到的 updateSearch 合并 patch，保留其它 search 字段', async () => {
    const { container, mount } = await mountApp()

    await act(async () => {
      captured?.navigate('/events/:id', { params: { id: 12 }, search: { page: 2, keyword: '旧值' } })
    })
    await waitFor(() => { expect(window.location.pathname).toBe('/events/12') })

    const button = container.querySelector('button')
    await act(async () => { click(button as Element) })
    await waitFor(() => {
      const search = new URLSearchParams(window.location.search)
      expect(search.get('page')).toBe('2')
      expect(search.get('keyword')).toBe('替换后')
    })

    await act(async () => { await mount.unmount() })
  })
})

describe('useNavigate', () => {
  it('按路由表导航并透传 replace', async () => {
    const { container, mount } = await mountApp()
    const spy = vi.spyOn(captured as Router, 'navigate')
    const button = container.querySelector('button')

    await act(async () => { click(button as Element) })
    expect(spy).toHaveBeenCalledWith('/events/:id', {
      params: { id: '10' },
      search: undefined,
      hash: undefined,
      replace: false,
    })
    await waitFor(() => { expect(window.location.pathname).toBe('/events/10') })

    await act(async () => { await mount.unmount() })
  })
})
