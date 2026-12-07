import '@testing-library/jest-dom/vitest'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'

import { defineWeb } from '../../core/app.js'
import { mountWebApp } from '../../core/mount.js'
import { browserPlatform } from '../../core/platform.js'
import { defineRoute } from '../../core/route.js'
import type { NavigationItem } from '../../components/dashboard-sidebar-navigation/index.js'
import type { NavigationLinkProps } from '../../components/navigation-link/index.js'
import { AppUserLayout } from './index.js'

const navItems: readonly NavigationItem[] = [
  { title: '概览', url: '/overview' },
  { title: '订单', url: '/orders' },
]

afterEach(() => {
  window.history.replaceState({}, '', '/')
  document.body.replaceChildren()
})

/** 记录渲染过的目标路径，用来断言 linkComponent 接管了所有链接 */
function makeLinkRecorder() {
  const tos: string[] = []

  const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
    tos.push(props.to)
    // aria-current 也要转发，否则高亮态落不到真实节点上
    return (
      <a
        ref={ref}
        data-testid="custom-link"
        href={props.to}
        className={props.className}
        aria-current={props['aria-current']}
      >
        {props.children}
      </a>
    )
  })

  return { Link, tos }
}

function headerOf(container: HTMLElement): HTMLElement {
  const header = container.querySelector('header')
  if (header === null) throw new Error('顶栏未渲染')
  return header
}

/** 带 `aria-current="page"` 的链接目标，顺序即渲染顺序 */
function activeHrefs(): string[] {
  return screen
    .queryAllByRole('link')
    .filter(link => link.getAttribute('aria-current') === 'page')
    .map(link => link.getAttribute('href') ?? '')
}

describe('AppUserLayout', () => {
  it("variant='minimal' 与 'standard' 产出不同顶栏形态", () => {
    const minimal = render(
      <AppUserLayout brand={<span>ACME</span>} navItems={navItems} activePath="/">内容</AppUserLayout>,
    )
    // floating：外层是浮层（py-3），内层导航条是圆角胶囊
    expect(headerOf(minimal.container)).toHaveClass('py-3')
    expect(minimal.container.querySelector('nav')).toHaveClass('rounded-full')
    minimal.unmount()

    const standard = render(
      <AppUserLayout brand={<span>ACME</span>} variant="standard" navItems={navItems} activePath="/">内容</AppUserLayout>,
    )
    // standard：整条顶栏带下边框，导航条不再是胶囊
    expect(headerOf(standard.container)).toHaveClass('border-b')
    expect(standard.container.querySelector('nav')).not.toHaveClass('rounded-full')
  })

  it('userNav 优先于 onSignIn 按钮', () => {
    const onSignIn = vi.fn()

    render(
      <AppUserLayout
        brand={<span>ACME</span>}
        activePath="/"
        onSignIn={onSignIn}
        userNav={<span data-testid="user-menu">张三</span>}
      >
        内容
      </AppUserLayout>,
    )

    // 桌面与移动端各渲染一份，故用 getAllBy*
    expect(screen.getAllByTestId('user-menu').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: '登录' })).not.toBeInTheDocument()
  })

  it('没有 userNav 时渲染登录按钮并回调 onSignIn', () => {
    const onSignIn = vi.fn()

    render(
      <AppUserLayout brand={<span>ACME</span>} activePath="/" onSignIn={onSignIn}>
        内容
      </AppUserLayout>,
    )

    const button = screen.getAllByRole('button', { name: '登录' })[0]
    button.click()

    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it('navItems 经 linkComponent 渲染，品牌默认指向 /', () => {
    const { Link, tos } = makeLinkRecorder()

    render(
      <AppUserLayout brand={<span>ACME</span>} navItems={navItems} activePath="/" linkComponent={Link}>
        内容
      </AppUserLayout>,
    )

    // 品牌链接先渲染，默认 '/'
    expect(tos[0]).toBe('/')
    // 顶栏导航走同一份 linkComponent，而不是侧栏的 DashboardSidebarNavigation
    expect(tos).toContain('/overview')
    expect(tos).toContain('/orders')
    expect(screen.getByRole('link', { name: '订单' })).toHaveAttribute('href', '/orders')
  })

  it('navItems 为空时不渲染导航', () => {
    const { container } = render(
      <AppUserLayout brand={<span>ACME</span>} activePath="/">内容</AppUserLayout>,
    )

    expect(screen.queryByRole('link', { name: '概览' })).not.toBeInTheDocument()
    // 顶栏里只剩品牌与右侧动作两个槽，导航槽不渲染
    expect(headerOf(container).querySelector('nav')?.children).toHaveLength(2)
  })

  it("contentMaxWidth='6xl' 产出 max-w-6xl；默认 full 不加限制", () => {
    const limited = render(
      <AppUserLayout brand={<span>ACME</span>} activePath="/" contentMaxWidth="6xl">内容</AppUserLayout>,
    )
    expect(limited.container.querySelector('main')).toHaveClass('max-w-6xl')
    limited.unmount()

    const full = render(<AppUserLayout brand={<span>ACME</span>} activePath="/">内容</AppUserLayout>)
    expect(full.container.querySelector('main')?.className).not.toMatch(/max-w-/)
  })

  it('footer 透传给 AppLayout', () => {
    render(
      <AppUserLayout brand={<span>ACME</span>} activePath="/" footer={<p>© ACME</p>}>
        内容
      </AppUserLayout>,
    )

    expect(screen.getByText('© ACME')).toBeInTheDocument()
  })
})

describe('AppUserLayout 顶栏高亮', () => {
  // 根路径 + 父项 + 子项 + 只是前缀相同的兄弟
  const nestedItems: readonly NavigationItem[] = [
    { title: '首页', url: '/' },
    { title: '管理', url: '/manage' },
    { title: '产品', url: '/manage/products' },
    { title: '管理后台', url: '/management' },
  ]

  it('activePath 在子路径时父项与自身都高亮', () => {
    render(
      <AppUserLayout brand={<span>ACME</span>} navItems={nestedItems} activePath="/manage/products">
        内容
      </AppUserLayout>,
    )

    // 与 DashboardSidebarNavigation 同一口径：父路径保持高亮，`/` 与 `/management` 不跟着亮
    expect(activeHrefs()).toEqual(['/manage', '/manage/products'])
    // 命中项带上与侧栏高亮同一组 token 的样式
    expect(screen.getByRole('link', { name: '管理' })).toHaveClass('bg-sidebar-accent')
    expect(screen.getByRole('link', { name: '首页' })).not.toHaveClass('bg-sidebar-accent')
  })

  it("activePath='/' 时只有根路径高亮", () => {
    render(
      <AppUserLayout brand={<span>ACME</span>} navItems={nestedItems} activePath="/">
        内容
      </AppUserLayout>,
    )

    expect(activeHrefs()).toEqual(['/'])
  })

  it('不传 activePath 时从路由内核读取当前路径', async () => {
    window.history.replaceState({}, '', '/manage/products')
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      routes: [defineRoute({
        path: '/manage/products',
        title: '产品',
        component: () => (
          <AppUserLayout brand={<span>ACME</span>} navItems={nestedItems}>
            内容
          </AppUserLayout>
        ),
      })],
    }), { container, env: {} }))

    expect(activeHrefs()).toEqual(['/manage', '/manage/products'])
    await act(async () => { await mount.unmount() })
  })

  it('末尾斜杠与 locale 前缀都归一后再判定', () => {
    render(
      <AppUserLayout brand={<span>ACME</span>} navItems={nestedItems} activePath="/zh-CN/manage/products/">
        内容
      </AppUserLayout>,
    )

    expect(activeHrefs()).toEqual(['/manage', '/manage/products'])
  })

  it('linkComponent 也拿到 aria-current', () => {
    const { Link } = makeLinkRecorder()

    render(
      <AppUserLayout
        brand={<span>ACME</span>}
        navItems={nestedItems}
        activePath="/manage/products"
        linkComponent={Link}
      >
        内容
      </AppUserLayout>,
    )

    expect(activeHrefs()).toEqual(['/manage', '/manage/products'])
  })
})
