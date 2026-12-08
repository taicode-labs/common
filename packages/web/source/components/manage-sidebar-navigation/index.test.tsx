import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { forwardRef } from 'react'
import type { ReactNode } from 'react'

import { AuthService } from '../../core/builtin/auth/service.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { toaster } from '../../core/builtin/toast/index.js'
import { WebCoreContext } from '../../core/design/router/runtime/context.js'
import { SidebarProvider } from '../../ui/sidebar.js'
import { ManageSidebarNavigation } from './index.js'
import type { NavigationGroup, NavigationItem } from './index.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'
import type { RuntimeCore } from '../../core/design/router/runtime/context.js'
import type { WebAuthService } from '../../core/builtin/auth/index.js'

const items: readonly NavigationItem[] = [
  { title: '概览', url: '/' },
  { title: '产品', url: '/manage/products' },
  { title: '订单', url: '/manage/orders' },
]

const groups: readonly NavigationGroup[] = [
  { key: 'manage', title: '管理', items: [{ title: '产品', url: '/manage/products' }] },
  { key: 'settings', title: '设置', items: [{ title: '成员', url: '/settings/members' }] },
]

/** 侧栏原语依赖侧栏上下文，测试里补一层 provider */
function renderNavigation(node: ReactNode, auth?: WebAuthService) {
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

function activeLinks(): string[] {
  return screen
    .queryAllByRole('link')
    .filter(link => link.getAttribute('aria-current') === 'page')
    .map(link => link.getAttribute('href') ?? '')
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('ManageSidebarNavigation', () => {
  it('平铺 items 按条数渲染', () => {
    renderNavigation(<ManageSidebarNavigation items={items} activePath="/" />)

    expect(screen.getAllByRole('link')).toHaveLength(items.length)
    expect(screen.getByRole('link', { name: '产品' })).toHaveAttribute('href', '/manage/products')
  })

  it('groups 渲染分组标题', () => {
    renderNavigation(<ManageSidebarNavigation groups={groups} activePath="/" />)

    expect(screen.getByText('管理')).toBeInTheDocument()
    expect(screen.getByText('设置')).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(2)
  })

  it('父项在子路径下保持高亮，`/` 只精确匹配', () => {
    renderNavigation(<ManageSidebarNavigation items={items} activePath="/manage/products" />)

    // 父路径与当前路径都高亮，`/` 不跟着亮
    expect(activeLinks()).toEqual(['/manage/products'])
  })

  it('子路径下父项与自身同时高亮', () => {
    const nested: readonly NavigationItem[] = [
      { title: '管理', url: '/manage' },
      { title: '产品', url: '/manage/products' },
      { title: '管理后台', url: '/management' },
    ]

    renderNavigation(<ManageSidebarNavigation items={nested} activePath="/manage/products" />)

    // `/manage` 是 `/manage/products` 的父项；`/management` 只是前缀相同，不算父项
    expect(activeLinks()).toEqual(['/manage', '/manage/products'])
  })

  it('末尾斜杠与 locale 前缀都归一', () => {
    renderNavigation(<ManageSidebarNavigation items={items} activePath="/zh-CN/manage/orders/" />)

    expect(activeLinks()).toEqual(['/manage/orders'])
  })

  it('没有 auth 时忽略 access，全部显示', () => {
    const withAccess: readonly NavigationItem[] = [
      { title: '概览', url: '/' },
      { title: '产品', url: '/manage/products', access: 'product:read' },
      { title: '订单', url: '/manage/orders', access: 'order:read' },
    ]

    renderNavigation(<ManageSidebarNavigation items={withAccess} activePath="/" />)

    expect(screen.getAllByRole('link')).toHaveLength(3)
  })

  it('配置 auth 后按 access 自动过滤菜单', async () => {
    const auth = new AuthService({
      loader: async () => ({
        user: { id: 'user-1' },
        permissions: [
          { service: 'product', operationId: 'read', effect: 'Allow' as const },
        ],
      }),
    })
    const withAccess: readonly NavigationItem[] = [
      { title: '概览', url: '/' },
      { title: '产品', url: '/manage/products', access: 'product:read' },
      { title: '订单', url: '/manage/orders', access: 'order:read' },
    ]

    renderNavigation(<ManageSidebarNavigation items={withAccess} activePath="/" />, auth)

    await waitFor(() => {
      expect(screen.getByRole('link', { name: '产品' })).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: '概览' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '订单' })).not.toBeInTheDocument()
  })

  it('linkComponent 接管渲染并拿到 to', () => {
    const received: string[] = []
    // 侧栏原语会把 className / data-* / ref 一并交给子元素，桩要原样转发
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      received.push(props.to)
      return (
        <a {...props} ref={ref} data-testid="custom-link" href={props.to}>
          {props.children}
        </a>
      )
    })

    renderNavigation(<ManageSidebarNavigation items={items} activePath="/manage/products" linkComponent={Link} />)

    expect(screen.getAllByTestId('custom-link')).toHaveLength(items.length)
    expect(new Set(received)).toEqual(new Set(items.map(item => item.url)))
    // 激活态照旧透传给调用方的链接组件
    expect(
      screen.getAllByTestId('custom-link').filter(link => link.getAttribute('aria-current') === 'page'),
    ).toHaveLength(1)
  })

  it('collapsible：点击分组标题收起子项并写入 localStorage', () => {
    renderNavigation(<ManageSidebarNavigation groups={groups} activePath="/" collapsible />)

    // 默认全展开
    expect(screen.getAllByRole('link')).toHaveLength(2)

    const trigger = screen.getByRole('button', { name: /管理/ })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: '产品' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(JSON.parse(window.localStorage.getItem('console.sidebar.collapsed-groups') ?? '[]')).toEqual(['manage'])
  })

  it('collapsible：自定义 storage key 且读回上次的收起状态', () => {
    window.localStorage.setItem('custom.collapsed', JSON.stringify(['settings']))

    renderNavigation(
      <ManageSidebarNavigation groups={groups} activePath="/" collapsible collapsedStorageKey="custom.collapsed" />,
    )

    expect(screen.queryByRole('link', { name: '成员' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /设置/ })).toHaveAttribute('aria-expanded', 'false')
  })
})
