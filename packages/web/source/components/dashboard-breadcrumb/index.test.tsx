import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

import { Breadcrumb, BreadcrumbProvider } from '../../features/breadcrumb/index.js'
import type { BreadcrumbItem } from '../../features/breadcrumb/index.js'
import { DashboardBreadcrumb } from './index.js'
import type { DashboardBreadcrumbLinkProps } from './index.js'

const home: BreadcrumbItem = { label: '首页', to: '/' }

const sections: Record<string, string> = { manage: '管理', users: '用户', detail: '详情' }
const resolveSection = (section: string) => sections[section]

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

function renderBreadcrumb(node: ReactNode) {
  return render(<BreadcrumbProvider>{node}</BreadcrumbProvider>)
}

describe('DashboardBreadcrumb', () => {
  it('没有 context items 时按 path 推导，最后一项是当前页且不可点击', () => {
    renderBreadcrumb(
      <DashboardBreadcrumb path="/manage/users" home={home} resolveSection={resolveSection} />,
    )

    const nav = screen.getByRole('navigation', { name: '面包屑' })
    const listItems = nav.querySelectorAll('li')
    expect(listItems).toHaveLength(3)
    expect(listItems[0]).toHaveTextContent('首页')
    expect(listItems[1]).toHaveTextContent('管理')
    expect(listItems[2]).toHaveTextContent('用户')

    // 中间项可点击
    const middleLink = screen.getByRole('link', { name: '管理' })
    expect(middleLink).toHaveAttribute('href', '/manage')

    // 最后一项：当前页标记，且不是链接
    const current = screen.getByText('用户')
    expect(current).toHaveAttribute('aria-current', 'page')
    expect(current.closest('a')).toBeNull()
    expect(screen.queryByRole('link', { name: '用户' })).toBeNull()
  })

  it('resolveSection 返回 undefined 时回退到原始段名', () => {
    renderBreadcrumb(<DashboardBreadcrumb path="/unknown/segment" home={home} />)

    expect(screen.getByText('unknown')).toBeInTheDocument()
    expect(screen.getByText('segment')).toHaveAttribute('aria-current', 'page')
  })

  it('path 就是首页时只渲染首页一项', () => {
    renderBreadcrumb(<DashboardBreadcrumb path="/" home={home} />)

    const nav = screen.getByRole('navigation', { name: '面包屑' })
    expect(nav.querySelectorAll('li')).toHaveLength(1)
    // 唯一一项也是当前页，不渲染成链接
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('首页')).toHaveAttribute('aria-current', 'page')
  })

  it('context 里有页面声明的 items 时优先使用 context', () => {
    renderBreadcrumb(
      <>
        <Breadcrumb
          items={[
            { label: '自定义首页', to: '/custom' },
            { label: '自定义当前页' },
          ]}
        />
        <DashboardBreadcrumb path="/manage/users" home={home} resolveSection={resolveSection} />
      </>,
    )

    expect(screen.getByRole('link', { name: '自定义首页' })).toHaveAttribute('href', '/custom')
    expect(screen.getByText('自定义当前页')).toHaveAttribute('aria-current', 'page')
    // 自动推导的结果完全让位
    expect(screen.queryByText('管理')).toBeNull()
    expect(screen.queryByText('用户')).toBeNull()
  })

  it('menu 项渲染成触发器，点击后弹出菜单内容', () => {
    renderBreadcrumb(
      <>
        <Breadcrumb
          items={[
            {
              label: '生产环境',
              menuLabel: '切换环境',
              menu: <button type="button">测试环境</button>,
            },
            { label: '当前页' },
          ]}
        />
        <DashboardBreadcrumb path="/" home={home} />
      </>,
    )

    // 菜单项不是链接，而是带下拉箭头的按钮
    const trigger = screen.getByRole('button', { name: '切换环境' })
    expect(trigger).toHaveTextContent('生产环境')
    expect(screen.queryByRole('button', { name: '测试环境' })).toBeNull()

    fireEvent.click(trigger)

    expect(screen.getByRole('button', { name: '测试环境' })).toBeInTheDocument()
  })

  it('context 里带 description 时最后一项变成页面说明触发器', () => {
    renderBreadcrumb(
      <>
        <Breadcrumb items={[{ label: '用户管理' }]} description="在这里管理所有用户。" />
        <DashboardBreadcrumb path="/" home={home} />
      </>,
    )

    const trigger = screen.getByRole('button', { name: '查看当前页面说明' })
    expect(screen.queryByText('在这里管理所有用户。')).toBeNull()

    fireEvent.click(trigger)

    expect(screen.getByText('在这里管理所有用户。')).toBeInTheDocument()
  })

  it('linkComponent 被调用并收到 to', () => {
    const linkComponent = vi.fn((props: DashboardBreadcrumbLinkProps) => (
      <a data-custom="1" href={props.to} className={props.className}>{props.children}</a>
    ))

    renderBreadcrumb(
      <>
        <Breadcrumb
          items={[
            { label: '用户列表', to: '/manage/users' },
            { label: '详情页' },
          ]}
        />
        <DashboardBreadcrumb path="/" home={home} linkComponent={linkComponent} />
      </>,
    )

    expect(linkComponent).toHaveBeenCalledTimes(1)
    expect(linkComponent.mock.calls[0]?.[0]).toMatchObject({ to: '/manage/users', children: '用户列表' })

    const link = screen.getByRole('link', { name: '用户列表' })
    expect(link).toHaveAttribute('data-custom', '1')
    expect(link).toHaveAttribute('href', '/manage/users')
  })

  it('默认链接把 search 拼进 href', () => {
    renderBreadcrumb(
      <>
        <Breadcrumb
          items={[
            { label: '用户列表', to: '/manage/users', search: { page: 2, status: 'active', empty: '' } },
            { label: '详情页' },
          ]}
        />
        <DashboardBreadcrumb path="/" home={home} />
      </>,
    )

    expect(screen.getByRole('link', { name: '用户列表' }))
      .toHaveAttribute('href', '/manage/users?page=2&status=active')
  })

  it('labels.ariaLabel 覆盖默认无障碍名称', () => {
    renderBreadcrumb(<DashboardBreadcrumb path="/" home={home} labels={{ ariaLabel: '当前位置' }} />)

    expect(screen.getByRole('navigation', { name: '当前位置' })).toBeInTheDocument()
  })
})
