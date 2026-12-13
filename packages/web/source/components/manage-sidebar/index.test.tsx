import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { forwardRef } from 'react'
import type { ReactNode } from 'react'

import { AuthService } from '../../core/builtin/auth/service.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { toaster } from '../../core/builtin/toast/index.js'
import { WebCoreContext } from '../../core/design/router/runtime/context.js'
import { SidebarProvider } from '../../ui/sidebar.js'
import { ManageSidebar } from './index.js'
import type { NavigationGroup } from '../manage-sidebar-navigation/index.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'
import type { RuntimeCore } from '../../core/design/router/runtime/context.js'
import type { WebAuthService } from '../../core/builtin/auth/index.js'

const groups: readonly NavigationGroup[] = [
  {
    key: 'manage',
    title: '管理',
    items: [
      { title: '产品', url: '/manage/products' },
      { title: '订单', url: '/manage/orders' },
    ],
  },
  {
    key: 'system',
    title: '系统',
    items: [{ title: '设置', url: '/settings', access: 'settings:read' }],
  },
]

/** 侧栏原语依赖侧栏上下文，测试里补一层 provider */
function renderSidebar(node: ReactNode, auth?: WebAuthService) {
  const core: RuntimeCore | null = auth === undefined
    ? null
    : {
        env: {},
        router: null as never,
        services: {},
        auth,
        toaster,
        platform: browserPlatform,
      }
  const content = core === null
    ? node
    : <WebCoreContext.Provider value={core}>{node}</WebCoreContext.Provider>
  return render(<SidebarProvider>{content}</SidebarProvider>)
}

function menuItems(): Element[] {
  return Array.from(document.querySelectorAll('[data-sidebar="menu-item"]'))
}

function sidebarContainer(): HTMLElement {
  const container = document.querySelector('[data-slot="sidebar-container"]')
  if (container === null) throw new Error('sidebar 未渲染')
  return container as HTMLElement
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('ManageSidebar', () => {
  it('渲染品牌与每个 group 的 items 条数', () => {
    renderSidebar(<ManageSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)

    expect(screen.getByText('ACME')).toBeInTheDocument()
    expect(screen.getByText('管理')).toBeInTheDocument()
    expect(screen.getByText('系统')).toBeInTheDocument()
    // 品牌是链接，菜单项不是，所以按 menu-item 数而不是 link 数
    expect(menuItems()).toHaveLength(3)
    expect(screen.getByRole('link', { name: '产品' })).toHaveAttribute('href', '/manage/products')
  })

  it('配置 auth 后被拒的条目连同空分组一起消失', async () => {
    const auth = new AuthService({
      loader: async () => ({
        user: { id: 'user-1' },
        permissions: [],
      }),
    })

    renderSidebar(<ManageSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />, auth)

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: '设置' })).not.toBeInTheDocument()
    })
    expect(menuItems()).toHaveLength(2)
    // 该分组被过滤空后，标题也不该留下
    expect(screen.queryByText('系统')).not.toBeInTheDocument()
  })

  it('固定渲染贴边侧栏，不再暴露外观变体', () => {
    renderSidebar(<ManageSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)
    expect(document.querySelector('[data-slot="sidebar"][data-variant]')).toBeNull()
    expect(sidebarContainer()).not.toHaveClass('p-2')
    expect(sidebarContainer()).toHaveClass('group-data-[side=left]:border-r')
  })

  it('侧栏收起时隐藏交互内容并可从键盘恢复', () => {
    renderSidebar(<ManageSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)

    const sidebar = document.querySelector('[data-slot="sidebar"]')
    if (sidebar === null) throw new Error('侧栏未渲染')

    expect(sidebar).toHaveAttribute('data-state', 'expanded')

    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(sidebar).toHaveAttribute('data-state', 'collapsed')
    expect(sidebar).toHaveAttribute('aria-hidden', 'true')

    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(sidebar).toHaveAttribute('data-state', 'expanded')
    expect(sidebar).not.toHaveAttribute('aria-hidden')
  })

  it('brandHref 经 linkComponent 渲染', () => {
    const tos: string[] = []
    // 品牌链接没有 Slot，但同一份 linkComponent 也交给 ManageSidebarNavigation，桩照旧转发 ref 与属性
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      tos.push(props.to)
      return (
        <a {...props} ref={ref} data-testid="custom-link" href={props.to}>
          {props.children}
        </a>
      )
    })

    renderSidebar(
      <ManageSidebar
        brand={<span>ACME</span>}
        brandHref="/manage/overview"
        groups={groups} activePath="/"
        linkComponent={Link}
      />,
    )

    // 品牌链接先渲染
    expect(tos[0]).toBe('/manage/overview')
    // ManageSidebarNavigation 的条目也走同一份 linkComponent
    expect(tos).toContain('/manage/products')
    expect(screen.getAllByTestId('custom-link')[0]).toHaveAttribute('href', '/manage/overview')
  })

  it("不传 brandHref 时品牌指向 '/'", () => {
    const tos: string[] = []
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      tos.push(props.to)
      return <a {...props} ref={ref} href={props.to}>{props.children}</a>
    })

    renderSidebar(<ManageSidebar brand={<span>ACME</span>} groups={groups} activePath="/" linkComponent={Link} />)

    expect(tos[0]).toBe('/')
  })

  it('渲染 footer 与 search 节点', () => {
    renderSidebar(
      <ManageSidebar
        brand={<span>ACME</span>}
        groups={groups} activePath="/"
        search={<div data-testid="sidebar-search">搜索</div>}
        footer={<div data-testid="sidebar-footer">版本 1.0</div>}
      />,
    )

    expect(screen.getByTestId('sidebar-search')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-footer')).toBeInTheDocument()
  })

  it('用户菜单固定在品牌区右侧，不进入 footer', () => {
    renderSidebar(
      <ManageSidebar
        brand={<span>ACME</span>}
        groups={groups}
        activePath="/"
        userMenu={{
          user: { name: 'Demo Admin', email: 'demo@example.com' },
          onSignOut: () => {},
        }}
        footer={<div data-testid="sidebar-footer">版本 1.0</div>}
      />,
    )

    const header = document.querySelector('[data-sidebar="header"]')
    const footer = document.querySelector('[data-sidebar="footer"]')
    if (header === null || footer === null) throw new Error('sidebar header/footer 未渲染')

    expect(within(header as HTMLElement).getByRole('button', { name: /Demo Admin/ })).toBeInTheDocument()
    expect(footer).not.toHaveTextContent('Demo Admin')
  })

  it('不传 footer/search 时不渲染空壳', () => {
    renderSidebar(<ManageSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)

    expect(document.querySelector('[data-slot="sidebar-footer"]')).toBeNull()
  })

  it('brandMobile 只在移动端断点显示，桌面品牌反之', () => {
    renderSidebar(
      <ManageSidebar
        brand={<span>ACME 财务</span>}
        brandMobile={<span>AC</span>}
        groups={groups} activePath="/"
      />,
    )

    const mobileBrand = screen.getByText('AC')
    const desktopBrand = screen.getByText('ACME 财务')

    expect(mobileBrand.parentElement).toHaveClass('md:hidden')
    expect(desktopBrand.parentElement).toHaveClass('hidden', 'md:flex')
  })
})
