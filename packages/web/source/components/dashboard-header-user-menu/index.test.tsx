import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'

import { DashboardHeaderUserMenu } from './index.js'
import type { DashboardHeaderUserMenuItem } from './index.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'

beforeAll(() => {
  // Radix 的菜单在 jsdom 下需要这几个 Pointer Events API，jsdom 没有实现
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

const user = { nickname: '张三', username: 'zhangsan' }

/** 打开下拉：Radix 的触发器在 Enter 键按下时展开菜单并把焦点移到第一项 */
function openMenu() {
  fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' })
}

describe('DashboardHeaderUserMenu', () => {
  it('点击菜单项调 onSelect', () => {
    const onSelect = vi.fn()
    const items: readonly DashboardHeaderUserMenuItem[] = [{ label: '账户中心', onSelect }]

    render(<DashboardHeaderUserMenu user={user} items={items} onSignOut={() => {}} />)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '账户中心' }))

    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('groups 优先于 items', () => {
    const items: readonly DashboardHeaderUserMenuItem[] = [{ label: '平铺项', onSelect: () => {} }]

    render(
      <DashboardHeaderUserMenu
        user={user}
        items={items}
        groups={[{ label: '管理', items: [{ label: '管理控制台' }] }]}
        onSignOut={() => {}}
      />,
    )
    openMenu()

    expect(screen.getByText('管理')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '管理控制台' })).toBeInTheDocument()
    expect(screen.queryByText('平铺项')).not.toBeInTheDocument()
  })

  it('点击登出调 onSignOut', () => {
    const onSignOut = vi.fn()

    render(<DashboardHeaderUserMenu user={user} onSignOut={onSignOut} signOutLabel="退出登录" />)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '退出登录' }))

    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('不传 signOutLabel 时用内置文案', () => {
    render(<DashboardHeaderUserMenu user={user} onSignOut={() => {}} />)
    openMenu()

    expect(screen.getByRole('menuitem', { name: '退出登录' })).toBeInTheDocument()
  })

  it('avatar 为空显示首字母', () => {
    const { unmount } = render(<DashboardHeaderUserMenu user={{ username: 'zhangsan' }} onSignOut={() => {}} />)

    // 没有 nickname 时用 username，首字母大写
    expect(screen.getByRole('button')).toHaveTextContent('Z')
    unmount()

    render(<DashboardHeaderUserMenu user={{ nickname: '张三', username: 'zhangsan' }} onSignOut={() => {}} />)
    expect(screen.getByRole('button')).toHaveTextContent('张')
  })

  it('顶栏形态只显示 nickname/username，不显示 email', () => {
    render(<DashboardHeaderUserMenu user={user} onSignOut={() => {}} />)
    openMenu()

    expect(screen.getByText('张三')).toBeInTheDocument()
    expect(screen.getByText('zhangsan')).toBeInTheDocument()
    expect(screen.queryByText(/@/)).not.toBeInTheDocument()
  })

  it('有 href 的菜单项用 linkComponent 渲染，点击同时触发 onSelect', () => {
    const onSelect = vi.fn()
    const tos: string[] = []
    // Slot 会把 role/tabIndex 等透传给链接组件，桩必须原样转发，否则菜单项失去键盘焦点
    const Link = forwardRef<HTMLAnchorElement, NavigationLinkProps>(function Link(props, ref) {
      tos.push(props.to)
      return (
        <a
          {...props}
          ref={ref}
          data-testid="custom-link"
          href={props.to}
          onClick={event => {
            // 先跑菜单项自己的 onClick（它会调 onSelect），再拦掉 jsdom 的整页跳转
            ;(props as { onClick?: (event: ReactMouseEvent<HTMLAnchorElement>) => void }).onClick?.(event)
            event.preventDefault()
          }}
        >
          {props.children}
        </a>
      )
    })

    render(
      <DashboardHeaderUserMenu
        user={user}
        items={[{ label: '账户中心', href: '/user', onSelect }]}
        onSignOut={() => {}}
        linkComponent={Link}
      />,
    )
    openMenu()

    const link = screen.getByTestId('custom-link')
    expect(link).toHaveAttribute('href', '/user')
    expect(tos.at(-1)).toBe('/user')

    fireEvent.click(link)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})
