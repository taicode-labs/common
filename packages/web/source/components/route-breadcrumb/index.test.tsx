import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'

import { defineWeb } from '../../core/design/app/define.js'
import { mountWebApp } from '../../core/design/app/mount.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { defineRoute } from '../../core/design/router/route.js'
import { defineSearch, searchField } from '../../core/design/router/search.js'
import { BreadcrumbOverride } from '../../features/breadcrumb/index.js'
import { BreadcrumbProvider } from '../../features/breadcrumb/provider.js'
import { RouteBreadcrumb } from './index.js'

beforeAll(() => {
  // Radix 的弹层在 jsdom 下需要这几个 Pointer Events API，jsdom 没有实现
  for (const [name, value] of [
    ['hasPointerCapture', () => false],
    ['setPointerCapture', () => {}],
    ['releasePointerCapture', () => {}],
    ['scrollIntoView', () => {}],
  ] as const) {
    if (!(name in Element.prototype)) {
      Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value })
    }
  }
})

afterEach(() => {
  window.history.replaceState({}, '', '/')
  document.body.replaceChildren()
})

function translated(title: string): string {
  return ({
    'routes.users': '用户',
    'routes.user_detail': '用户详情',
    'routes.override': '覆盖页',
  } as Record<string, string>)[title] ?? title
}

interface BreadcrumbHostProps {
  readonly children?: ReactNode
}

function BreadcrumbHost(props: BreadcrumbHostProps) {
  return (
    <BreadcrumbProvider>
      <RouteBreadcrumb translateTitle={translated} />
      {props.children}
    </BreadcrumbProvider>
  )
}

function DetailPage() {
  return <BreadcrumbHost><main>detail</main></BreadcrumbHost>
}

function ListPage() {
  return <BreadcrumbHost><main>list</main></BreadcrumbHost>
}

function OverridePage() {
  return (
    <BreadcrumbProvider>
      <BreadcrumbOverride
        items={[
          { label: '自定义首页', to: '/custom' },
          { label: '自定义当前页' },
        ]}
        description="覆盖页说明"
      />
      <RouteBreadcrumb />
    </BreadcrumbProvider>
  )
}

function MenuPage() {
  return (
    <BreadcrumbProvider>
      <BreadcrumbOverride
        items={[
          {
            label: '生产环境',
            menuLabel: '切换环境',
            menu: <button type="button">测试环境</button>,
          },
          { label: '当前页' },
        ]}
      />
      <RouteBreadcrumb />
    </BreadcrumbProvider>
  )
}

const routes = [
  defineRoute({
    path: '/:locale?',
    children: [
      defineRoute({
        path: 'manage',
        title: '管理',
        breadcrumb: false,
        children: [
          defineRoute({
            path: 'users',
            title: 'routes.users',
            search: defineSearch({
              userId: searchField.string({ optional: true }),
              tab: searchField.enum(['profile', 'activity'], { default: 'profile' }),
            }),
            children: [
              defineRoute({
                path: '',
                title: 'routes.users',
                search: defineSearch({
                  userId: searchField.string({ optional: true }),
                  tab: searchField.enum(['profile', 'activity'], { default: 'profile' }),
                }),
                component: ListPage,
              }),
              defineRoute({
                path: 'detail',
                title: 'routes.user_detail',
                search: defineSearch({
                  userId: searchField.string({ optional: true }),
                }),
                breadcrumb: ({ search }) => ({
                  label: `用户 ${(search as { userId?: string }).userId ?? ''}`,
                }),
                component: DetailPage,
              }),
            ],
          }),
        ],
      }),
      defineRoute({ path: 'override', title: 'routes.override', component: OverridePage }),
      defineRoute({ path: 'menu', title: '环境', component: MenuPage }),
      defineRoute({
        path: 'scoped',
        title: '分组',
        children: [
          defineRoute({
            path: 'page',
            title: '页面',
            search: defineSearch({
              filter: searchField.string({ optional: true }),
            }),
            component: ListPage,
          }),
        ],
      }),
    ],
  }),
]

async function mountAt(path: string) {
  window.history.replaceState({}, '', path)
  const container = document.createElement('div')
  document.body.append(container)
  const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
    routes,
  }), { container, env: {} }))
  return { container, mount }
}

describe('RouteBreadcrumb', () => {
  it('从路由 trail 自动生成标题、locale 链接、动态末项，并把实体 query 带到祖先', async () => {
    const { mount } = await mountAt('/zh-CN/manage/users/detail?userId=42&tab=activity')

    const nav = screen.getByRole('navigation', { name: '面包屑' })
    expect(nav.querySelectorAll('li')).toHaveLength(2)
    expect(screen.getByRole('link', { name: '用户' }))
      .toHaveAttribute('href', '/zh-CN/manage/users?userId=42&tab=activity')
    expect(screen.getByText('用户 42')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByText('管理')).toBeNull()

    await act(async () => { await mount.unmount() })
  })

  it('分组与 index 页面共用路径时只保留最后一项', async () => {
    const { mount } = await mountAt('/manage/users')

    const nav = screen.getByRole('navigation', { name: '面包屑' })
    expect(nav.querySelectorAll('li')).toHaveLength(1)
    expect(screen.getByText('用户')).toHaveAttribute('aria-current', 'page')

    await act(async () => { await mount.unmount() })
  })

  it('没有 search schema 的祖先不继承子页面 query', async () => {
    const { mount } = await mountAt('/scoped/page?filter=1')

    expect(screen.getByRole('link', { name: '分组' }))
      .toHaveAttribute('href', '/scoped')
    expect(screen.getByText('页面')).toHaveAttribute('aria-current', 'page')

    await act(async () => { await mount.unmount() })
  })

  it('BreadcrumbOverride 优先于自动路由项，并保留页面说明入口', async () => {
    const { mount } = await mountAt('/override')

    await waitFor(() => {
      expect(screen.getByRole('link', { name: '自定义首页' })).toBeInTheDocument()
    })
    expect(screen.getByText('自定义当前页').closest('button')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByText('覆盖页')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '查看当前页面说明' }))
    expect(screen.getByText('覆盖页说明')).toBeInTheDocument()

    await act(async () => { await mount.unmount() })
  })

  it('覆盖项支持菜单触发器', async () => {
    const { mount } = await mountAt('/menu')

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '切换环境' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: '测试环境' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '切换环境' }))
    expect(screen.getByRole('button', { name: '测试环境' })).toBeInTheDocument()

    await act(async () => { await mount.unmount() })
  })

  it('默认使用内置无障碍名称', async () => {
    const { mount } = await mountAt('/manage/users')

    expect(screen.getByRole('navigation', { name: '面包屑' })).toBeInTheDocument()
    await act(async () => { await mount.unmount() })
  })
})
