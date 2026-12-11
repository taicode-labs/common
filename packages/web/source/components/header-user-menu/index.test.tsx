import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'

import { HeaderUserMenu } from './index.js'
import type { HeaderUserMenuItem } from './index.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'

const manageEntryState = vi.hoisted(() => ({ visible: false }))

vi.mock('../user-menu-manage-entry/index.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../user-menu-manage-entry/index.js')>()
  return {
    ...actual,
    useManageEntryVisible: () => manageEntryState.visible,
  }
})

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

beforeEach(() => {
  manageEntryState.visible = false
})

const user = { nickname: '张三', username: 'zhangsan' }

/** 打开下拉：Radix 的触发器在 Enter 键按下时展开菜单并把焦点移到第一项 */
function openMenu() {
  fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' })
}

describe('HeaderUserMenu', () => {
  it('点击菜单项调 onSelect', () => {
    const onSelect = vi.fn()
    const items: readonly HeaderUserMenuItem[] = [{ label: '账户中心', onSelect }]

    render(<HeaderUserMenu user={user} items={items} onSignOut={() => {}} />)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '账户中心' }))

    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('groups 优先于 items', () => {
    const items: readonly HeaderUserMenuItem[] = [{ label: '平铺项', onSelect: () => {} }]

    render(
      <HeaderUserMenu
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

    render(<HeaderUserMenu user={user} onSignOut={onSignOut} signOutLabel="退出登录" />)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '退出登录' }))

    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('管理后台入口始终排在普通菜单项之后、登出之前', () => {
    manageEntryState.visible = true

    render(
      <HeaderUserMenu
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
  })

  it('管理后台入口固定跳转 /manage', () => {
    manageEntryState.visible = true

    render(
      <HeaderUserMenu
        user={user}
        onSignOut={() => {}}
      />,
    )
    openMenu()

    expect(screen.getByRole('menuitem', { name: '管理后台' })).toHaveAttribute('href', '/manage')
  })

  it('不传 signOutLabel 时用内置文案', () => {
    render(<HeaderUserMenu user={user} onSignOut={() => {}} />)
    openMenu()

    expect(screen.getByRole('menuitem', { name: '退出登录' })).toBeInTheDocument()
  })

  it('avatar 为空显示首字母', () => {
    const { unmount } = render(<HeaderUserMenu user={{ username: 'zhangsan' }} onSignOut={() => {}} />)

    // 没有 nickname 时用 username，首字母大写
    expect(screen.getByRole('button')).toHaveTextContent('Z')
    unmount()

    render(<HeaderUserMenu user={{ nickname: '张三', username: 'zhangsan' }} onSignOut={() => {}} />)
    expect(screen.getByRole('button')).toHaveTextContent('张')
  })

  it('顶栏形态只显示 nickname/username，不显示 email', () => {
    render(<HeaderUserMenu user={user} onSignOut={() => {}} />)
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
      <HeaderUserMenu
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
