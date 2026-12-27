import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'

import { SidebarProvider } from '../../ui/sidebar.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'
import { UserMenu } from './index.js'
import type { UserMenuItem } from './index.js'

const manageEntryState = vi.hoisted(() => ({ visible: false }))

vi.mock('../../core/builtin/auth/context.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../core/builtin/auth/context.js')>()
  return {
    ...actual,
    useOptionalAuth: () => ({
      subscribe: () => () => {},
      hasManagePermission: manageEntryState.visible,
    }),
  }
})

beforeAll(() => {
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

beforeEach(() => {
  manageEntryState.visible = false
})

function openMenu(trigger?: HTMLElement): void {
  fireEvent.keyDown(trigger ?? screen.getAllByRole('button')[0], { key: 'Enter' })
}

function renderSidebar(node: ReactNode) {
  return render(<SidebarProvider>{node}</SidebarProvider>)
}

describe('UserMenu header variant', () => {
  const user = { name: '张三', username: 'zhangsan' }

  it('点击菜单项调 onSelect', () => {
    const onSelect = vi.fn()
    const items: readonly UserMenuItem[] = [{ label: '账户中心', onSelect }]

    render(<UserMenu variant="header" user={user} items={items} onSignOut={() => {}} />)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '账户中心' }))

    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('groups 优先于 items', () => {
    render(
      <UserMenu
        variant="header"
        user={user}
        items={[{ label: '平铺项', onSelect: () => {} }]}
        groups={[{ label: '管理', items: [{ label: '管理控制台' }] }]}
        onSignOut={() => {}}
      />,
    )
    openMenu()

    expect(screen.getByText('管理')).toBeInTheDocument()
    expect(screen.queryByText('平铺项')).not.toBeInTheDocument()
  })

  it('管理后台入口排在普通菜单项之后、登出之前', () => {
    manageEntryState.visible = true

    render(
      <UserMenu
        variant="header"
        user={user}
        items={[
          { label: '账户中心', onSelect: () => {} },
          { label: '偏好设置', onSelect: () => {} },
        ]}
        onSignOut={() => {}}
      />,
    )
    openMenu()

    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      '账户中心',
      '偏好设置',
      '管理后台',
      '退出登录',
    ])
    expect(screen.getByRole('menuitem', { name: '管理后台' })).toHaveAttribute('href', '/manage')
  })

  it('顶栏只显示姓名和 username，不显示 email', () => {
    render(
      <UserMenu
        variant="header"
        user={{ ...user, email: 'zhangsan@example.com' }}
        onSignOut={() => {}}
      />,
    )

    expect(screen.getByRole('button')).toHaveTextContent('张')
    openMenu()
    expect(screen.getByText('zhangsan')).toBeInTheDocument()
    expect(screen.queryByText('zhangsan@example.com')).not.toBeInTheDocument()
  })

  it('顶栏头像使用 24px 紧凑尺寸，菜单头部左对齐', () => {
    render(<UserMenu variant="header" user={user} onSignOut={() => {}} />)
    const trigger = screen.getByRole('button', { name: '张三' })
    const avatar = trigger.querySelector('[data-slot="avatar"]')

    expect(avatar).toHaveClass('size-6')
    expect(avatar).not.toHaveClass('size-(--control-sm)')

    openMenu(trigger)
    const headerRow = screen.getByText('张三').parentElement?.parentElement
    expect(headerRow).toHaveClass('flex-col', 'items-start')
    expect(headerRow).not.toHaveClass('items-center')
  })

  it('有 href 的菜单项用 linkComponent 渲染，点击同时触发 onSelect', () => {
    const onSelect = vi.fn()
    const tos: string[] = []
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      tos.push(props.to)
      return (
        <a
          {...props}
          ref={ref}
          data-testid="custom-link"
          href={props.to}
          onClick={event => {
            ;(props as { onClick?: (event: ReactMouseEvent<HTMLAnchorElement>) => void }).onClick?.(event)
            event.preventDefault()
          }}
        >
          {props.children}
        </a>
      )
    })

    render(
      <UserMenu
        variant="header"
        user={user}
        items={[{ label: '账户中心', href: '/user', onSelect }]}
        onSignOut={() => {}}
        linkComponent={Link}
      />,
    )
    openMenu()
    const link = screen.getByTestId('custom-link')
    fireEvent.click(link)

    expect(link).toHaveAttribute('href', '/user')
    expect(tos.at(-1)).toBe('/user')
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})

describe('UserMenu sidebar variant', () => {
  const user = { name: '张三', email: 'zhangsan@example.com' }

  it('固定使用紧凑触发器，只显示姓名', () => {
    renderSidebar(<UserMenu variant="sidebar" user={user} onSignOut={() => {}} />)
    const trigger = screen.getByRole('button', { name: /张三/ })

    expect(trigger).toHaveTextContent('张三')
    expect(trigger).not.toHaveTextContent('zhangsan@example.com')
  })

  it('菜单头部显示邮箱，并支持自定义 fallbackText', () => {
    renderSidebar(
      <UserMenu
        variant="sidebar"
        user={{ name: '张三', email: 'zhangsan@example.com' }}
        fallbackText="CN"
        onSignOut={() => {}}
      />,
    )
    const trigger = screen.getByRole('button', { name: /张三/ })
    expect(trigger).toHaveTextContent('CN')

    openMenu(trigger)
    expect(screen.getAllByText('张三')).toHaveLength(2)
    expect(screen.getByText('zhangsan@example.com')).toBeInTheDocument()
  })

  it('保留菜单项、管理入口和登出顺序', () => {
    manageEntryState.visible = true
    const onSignOut = vi.fn()

    renderSidebar(
      <UserMenu
        variant="sidebar"
        user={user}
        items={[
          { label: '消息中心', onSelect: () => {} },
          { label: '账户中心', onSelect: () => {} },
        ]}
        onSignOut={onSignOut}
      />,
    )
    openMenu(screen.getByRole('button', { name: /张三/ }))

    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      '消息中心',
      '账户中心',
      '管理后台',
      '退出登录',
    ])
    fireEvent.click(screen.getByRole('menuitem', { name: '退出登录' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })
})
