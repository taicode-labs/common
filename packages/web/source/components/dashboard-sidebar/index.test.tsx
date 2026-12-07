import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'
import type { ReactNode } from 'react'

import { SidebarProvider } from '../../ui/sidebar.js'
import { DashboardSidebar } from './index.js'
import type { NavigationGroup } from '../dashboard-sidebar-navigation/index.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'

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
    items: [{ title: '设置', url: '/settings', operation: 'settings.read' }],
  },
]

/** 侧栏原语依赖侧栏上下文，测试里补一层 provider */
function renderSidebar(node: ReactNode) {
  return render(<SidebarProvider>{node}</SidebarProvider>)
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

describe('DashboardSidebar', () => {
  it('渲染品牌与每个 group 的 items 条数', () => {
    renderSidebar(<DashboardSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)

    expect(screen.getByText('ACME')).toBeInTheDocument()
    expect(screen.getByText('管理')).toBeInTheDocument()
    expect(screen.getByText('系统')).toBeInTheDocument()
    // 品牌是链接，菜单项不是，所以按 menu-item 数而不是 link 数
    expect(menuItems()).toHaveLength(3)
    expect(screen.getByRole('link', { name: '产品' })).toHaveAttribute('href', '/manage/products')
  })

  it('can 透传给 DashboardSidebarNavigation，被拒的条目连同空分组一起消失', () => {
    const can = vi.fn((operation: string | undefined) => operation !== 'settings.read')

    renderSidebar(<DashboardSidebar brand={<span>ACME</span>} groups={groups} activePath="/" can={can} />)

    expect(can).toHaveBeenCalledWith('settings.read')
    expect(menuItems()).toHaveLength(2)
    expect(screen.queryByRole('link', { name: '设置' })).not.toBeInTheDocument()
    // 该分组被过滤空后，标题也不该留下
    expect(screen.queryByText('系统')).not.toBeInTheDocument()
  })

  it("variant='inset' 与 'sidebar' 产出不同 class", () => {
    const { unmount } = renderSidebar(
      <DashboardSidebar brand={<span>ACME</span>} groups={groups} activePath="/" variant="inset" />,
    )
    const insetVariant = document
      .querySelector('[data-slot="sidebar"][data-variant]')
      ?.getAttribute('data-variant')
    expect(insetVariant).toBe('inset')
    // inset 走圆角内嵌：容器自身带 p-2 内边距
    expect(sidebarContainer()).toHaveClass('p-2')
    unmount()

    renderSidebar(<DashboardSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)
    const plainVariant = document
      .querySelector('[data-slot="sidebar"][data-variant]')
      ?.getAttribute('data-variant')
    expect(plainVariant).toBe('sidebar')
    // 贴边形态没有 p-2，改由 border-r 收边
    expect(sidebarContainer()).not.toHaveClass('p-2')
    expect(sidebarContainer()).toHaveClass('group-data-[side=left]:border-r')
  })

  it('brandHref 经 linkComponent 渲染', () => {
    const tos: string[] = []
    // 品牌链接没有 Slot，但同一份 linkComponent 也交给 DashboardSidebarNavigation，桩照旧转发 ref 与属性
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      tos.push(props.to)
      return (
        <a {...props} ref={ref} data-testid="custom-link" href={props.to}>
          {props.children}
        </a>
      )
    })

    renderSidebar(
      <DashboardSidebar
        brand={<span>ACME</span>}
        brandHref="/manage/overview"
        groups={groups} activePath="/"
        linkComponent={Link}
      />,
    )

    // 品牌链接先渲染
    expect(tos[0]).toBe('/manage/overview')
    // DashboardSidebarNavigation 的条目也走同一份 linkComponent
    expect(tos).toContain('/manage/products')
    expect(screen.getAllByTestId('custom-link')[0]).toHaveAttribute('href', '/manage/overview')
  })

  it("不传 brandHref 时品牌指向 '/'", () => {
    const tos: string[] = []
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      tos.push(props.to)
      return <a {...props} ref={ref} href={props.to}>{props.children}</a>
    })

    renderSidebar(<DashboardSidebar brand={<span>ACME</span>} groups={groups} activePath="/" linkComponent={Link} />)

    expect(tos[0]).toBe('/')
  })

  it('渲染 footer 与 search 节点', () => {
    renderSidebar(
      <DashboardSidebar
        brand={<span>ACME</span>}
        groups={groups} activePath="/"
        search={<div data-testid="sidebar-search">搜索</div>}
        footer={<div data-testid="sidebar-footer">版本 1.0</div>}
      />,
    )

    expect(screen.getByTestId('sidebar-search')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-footer')).toBeInTheDocument()
  })

  it('不传 footer/search 时不渲染空壳', () => {
    renderSidebar(<DashboardSidebar brand={<span>ACME</span>} groups={groups} activePath="/" />)

    expect(document.querySelector('[data-slot="sidebar-footer"]')).toBeNull()
  })

  it('brandMobile 只在移动端断点显示，桌面品牌反之', () => {
    renderSidebar(
      <DashboardSidebar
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
