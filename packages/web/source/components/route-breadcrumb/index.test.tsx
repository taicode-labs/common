import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'

import { defineApp } from '../../core/design/app/define.js'
import { mountApp } from '../../core/design/app/mount.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { defineRoute } from '../../core/design/router/route.js'
import { defineSearch, searchField } from '../../core/design/router/search.js'
import { useCore } from '../../core/design/router/runtime/context.js'
import { RouteBreadcrumb } from './index.js'

let titleContextKeys: string[] = []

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
  titleContextKeys = []
  window.history.replaceState({}, '', '/')
  document.body.replaceChildren()
})

function translated(title: string): string {
  return ({
    'routes.users': '用户',
    'routes.users_index': '用户列表',
    'routes.user_detail': '用户详情',
  } as Record<string, string>)[title] ?? title
}

interface BreadcrumbHostProps {
  readonly children?: ReactNode
}

function BreadcrumbHost(props: BreadcrumbHostProps) {
  return (
    <>
      <RouteBreadcrumb translateTitle={translated} />
      {props.children}
    </>
  )
}

function DetailPage() {
  const router = useCore().router
  return (
    <BreadcrumbHost>
      <main>
        detail
        <button
          type="button"
          onClick={() => {
            router.navigate('/manage/users/detail', { search: { userId: '43' } })
          }}
        >
          切换用户
        </button>
      </main>
    </BreadcrumbHost>
  )
}

function ListPage() {
  return <BreadcrumbHost><main>list</main></BreadcrumbHost>
}

function DescriptionPage() {
  return (
    <>
      <RouteBreadcrumb />
      <main>说明页</main>
    </>
  )
}

function EntityLayout(props: BreadcrumbHostProps) {
  return <>{props.children}</>
}

function EntitySummaryPage() {
  return <BreadcrumbHost><main>摘要</main></BreadcrumbHost>
}

const routes = [
  defineRoute({
    path: '/:locale?',
    children: [
      defineRoute({
        path: 'manage',
        title: '管理',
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
                title: 'routes.users_index',
                search: defineSearch({
                  userId: searchField.string({ optional: true }),
                  tab: searchField.enum(['profile', 'activity'], { default: 'profile' }),
                }),
                component: ListPage,
              }),
              defineRoute({
                path: 'detail',
                title: (context) => {
                  titleContextKeys = Object.keys(context).sort()
                  return context.data?.name ?? 'routes.user_detail'
                },
                search: defineSearch({
                  userId: searchField.string({ optional: true }),
                }),
                loader: ({ search }) => ({ name: `用户 ${search.userId ?? ''}` }),
                component: DetailPage,
              }),
            ],
          }),
        ],
      }),
      defineRoute({
        path: 'description',
        title: '说明页',
        head: { description: '说明页的页面信息' },
        component: DescriptionPage,
      }),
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
      defineRoute({
        path: 'entities',
        title: '实体',
        children: [
          defineRoute({
            path: 'detail',
            title: ({ data }) => data?.name ?? '实体详情',
            search: defineSearch({
              entityId: searchField.string({ optional: true }),
            }),
            loader: ({ search }) => ({ name: `实体 ${search.entityId ?? ''}` }),
            component: EntityLayout,
            children: [
              defineRoute({
                path: 'summary',
                title: '摘要',
                component: EntitySummaryPage,
              }),
            ],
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
  const mount = await act(async () => mountApp(defineApp({
    modules: {
      routes,
    },
  }), browserPlatform, { container, env: {} }))
  return { container, mount }
}

describe('RouteBreadcrumb', () => {
  it('严格按声明路由树生成层级，动态末项读取 loader 数据', async () => {
    const { mount } = await mountAt('/zh-CN/manage/users/detail?userId=42&tab=activity')

    const nav = screen.getByRole('navigation', { name: '面包屑' })
    expect(nav.querySelectorAll('[data-slot="breadcrumb-item"]')).toHaveLength(3)
    expect(screen.getByRole('link', { name: '管理' }))
      .toHaveAttribute('href', '/zh-CN/manage')
    expect(screen.getByRole('link', { name: '用户' }))
      .toHaveAttribute('href', '/zh-CN/manage/users?userId=42&tab=activity')
    const dynamicTitle = screen.getByText('用户 42')
    expect(dynamicTitle).toHaveAttribute('aria-current', 'page')
    expect(dynamicTitle).toHaveClass('font-mono')
    expect(dynamicTitle.closest('li')).toHaveAttribute('data-route-breadcrumb-dynamic', 'true')
    expect(screen.getByRole('link', { name: '用户' }).closest('li'))
      .not.toHaveAttribute('data-route-breadcrumb-dynamic')
    expect(titleContextKeys).toEqual(['data', 'params', 'path', 'search'])

    await act(async () => { await mount.unmount() })
  })

  it('分组与 index 页面共用路径时按声明树逐项出现', async () => {
    const { mount } = await mountAt('/manage/users')

    const nav = screen.getByRole('navigation', { name: '面包屑' })
    expect(nav.querySelectorAll('[data-slot="breadcrumb-item"]')).toHaveLength(3)
    expect(screen.getByRole('link', { name: '管理' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '用户' })).toBeInTheDocument()
    expect(screen.getByText('用户列表')).toHaveAttribute('aria-current', 'page')

    await act(async () => { await mount.unmount() })
  })

  it('点击祖先面包屑回到对应层级', async () => {
    const { mount } = await mountAt('/zh-CN/manage/users/detail?userId=42')

    fireEvent.click(screen.getByRole('link', { name: '用户' }))
    await waitFor(() => {
      expect(window.location.pathname).toBe('/zh-CN/manage/users')
    })
    expect(screen.getByRole('main')).toHaveTextContent('list')

    await act(async () => { await mount.unmount() })
  })

  it('同一路径的 search 变化会重新执行 loader 并刷新动态标题', async () => {
    const { mount } = await mountAt('/zh-CN/manage/users/detail?userId=42')

    expect(screen.getByText('用户 42')).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByRole('button', { name: '切换用户' }))

    await waitFor(() => {
      expect(window.location.search).toBe('?userId=43')
      expect(screen.getByText('用户 43')).toHaveAttribute('aria-current', 'page')
    })
    expect(screen.queryByText('用户 42')).toBeNull()

    await act(async () => { await mount.unmount() })
  })

  it('没有 search schema 的祖先不继承子页面 query', async () => {
    const { mount } = await mountAt('/scoped/page?filter=1')

    expect(screen.getByRole('link', { name: '分组' }))
      .toHaveAttribute('href', '/scoped')
    expect(screen.getByText('页面')).toHaveAttribute('aria-current', 'page')

    await act(async () => { await mount.unmount() })
  })

  it('动态实体祖先只标识当前记录，不渲染会重定向的链接', async () => {
    const { mount } = await mountAt('/entities/detail/summary?entityId=9')

    expect(screen.getByRole('link', { name: '实体' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '实体 9' })).toBeNull()
    expect(screen.getByText('实体 9').tagName).toBe('SPAN')

    await act(async () => { await mount.unmount() })
  })

  it('页面说明来自当前路由的 head.description', async () => {
    const { mount } = await mountAt('/description')

    expect(screen.getByRole('button', { name: '查看当前页面说明' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByRole('button', { name: '查看当前页面说明' }))
    expect(screen.getByText('说明页的页面信息')).toBeInTheDocument()

    await act(async () => { await mount.unmount() })
  })

  it('默认使用内置无障碍名称', async () => {
    const { mount } = await mountAt('/manage/users')

    expect(screen.getByRole('navigation', { name: '面包屑' })).toBeInTheDocument()
    await act(async () => { await mount.unmount() })
  })
})
