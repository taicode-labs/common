import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'

import { SidebarProvider } from '../../ui/sidebar.js'
import { ManageSidebarUserMenu } from './index.js'
import type { ManageSidebarUserMenuItem } from './index.js'
import type { NavigationLinkProps } from '../navigation-link/index.js'

const manageEntryState = vi.hoisted(() => ({ visible: false }))

vi.mock('../user-menu-manage-entry/index.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../user-menu-manage-entry/index.js')>()
  return {
    ...actual,
    useManageEntryVisible: () => manageEntryState.visible,
  }
})

const user = { name: '张三', email: 'zhangsan@example.com' }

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

function renderSidebarUserMenu(node: ReactNode) {
  return render(<SidebarProvider>{node}</SidebarProvider>)
}

/** 打开下拉：Radix 的触发器在 Enter 键按下时展开菜单并把焦点移到第一项 */
function openMenu(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: 'Enter' })
}

function triggerButton(): HTMLElement {
  return screen.getAllByRole('button')[0] as HTMLElement
}

describe('ManageSidebarUserMenu', () => {
  it('默认形态显示姓名与邮箱，compact 只显示姓名', () => {
    const { unmount } = renderSidebarUserMenu(<ManageSidebarUserMenu user={user} onSignOut={() => {}} />)

    expect(triggerButton()).toHaveTextContent('张三')
    expect(triggerButton()).toHaveTextContent('zhangsan@example.com')
    unmount()

    renderSidebarUserMenu(<ManageSidebarUserMenu user={user} onSignOut={() => {}} compact />)
    expect(triggerButton()).toHaveTextContent('张三')
    expect(triggerButton()).not.toHaveTextContent('zhangsan@example.com')
  })

  it('点击菜单项调 onSelect', () => {
    const onSelect = vi.fn()
    const items: readonly ManageSidebarUserMenuItem[] = [{ label: '账户中心', onSelect }]

    renderSidebarUserMenu(<ManageSidebarUserMenu user={user} items={items} onSignOut={() => {}} />)
    openMenu(triggerButton())
    fireEvent.click(screen.getByRole('menuitem', { name: '账户中心' }))

    expect(onSelect).toHaveBeenCalledTimes(1)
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
    const items: readonly ManageSidebarUserMenuItem[] = [{ label: '账户中心', href: '/user', onSelect }]

    renderSidebarUserMenu(
      <ManageSidebarUserMenu user={user} items={items} onSignOut={() => {}} linkComponent={Link} />,
    )
    openMenu(triggerButton())

    const link = screen.getByTestId('custom-link')
    expect(link).toHaveAttribute('href', '/user')
    expect(tos.at(-1)).toBe('/user')

    fireEvent.click(link)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('没有 linkComponent 时 href 走普通 a 标签', () => {
    const items: readonly ManageSidebarUserMenuItem[] = [{ label: '账户中心', href: '/user' }]

    renderSidebarUserMenu(<ManageSidebarUserMenu user={user} items={items} onSignOut={() => {}} />)
    openMenu(triggerButton())

    // 默认链接透传了 Slot 给的 menuitem 语义
    expect(screen.getByRole('menuitem', { name: '账户中心' })).toHaveAttribute('href', '/user')
  })

  it('点击登出调 onSignOut', () => {
    const onSignOut = vi.fn()

    renderSidebarUserMenu(<ManageSidebarUserMenu user={user} onSignOut={onSignOut} signOutLabel="退出登录" />)
    openMenu(triggerButton())
    fireEvent.click(screen.getByRole('menuitem', { name: '退出登录' }))

    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('管理后台入口始终排在普通菜单项之后、登出之前', () => {
    manageEntryState.visible = true

    const items: readonly ManageSidebarUserMenuItem[] = [
      { label: '消息中心', onSelect: () => {} },
      { label: '账户中心', onSelect: () => {} },
    ]

    renderSidebarUserMenu(
      <ManageSidebarUserMenu
        user={user}
        items={items}
        onSignOut={() => {}}
      />,
    )
    openMenu(triggerButton())

    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      '消息中心',
      '账户中心',
      '管理后台',
      '退出登录',
    ])
  })

  it('只有管理后台入口时也渲染菜单分组', () => {
    manageEntryState.visible = true

    renderSidebarUserMenu(
      <ManageSidebarUserMenu
        user={user}
        onSignOut={() => {}}
      />,
    )
    openMenu(triggerButton())

    const link = screen.getByRole('menuitem', { name: '管理后台' })
    expect(link).toHaveAttribute('href', '/manage')
  })

  it('不传 signOutLabel 时用内置文案', () => {
    renderSidebarUserMenu(<ManageSidebarUserMenu user={user} onSignOut={() => {}} />)
    openMenu(triggerButton())

    expect(screen.getByRole('menuitem', { name: '退出登录' })).toBeInTheDocument()
  })

  it('avatar 为空时显示 fallbackText', () => {
    renderSidebarUserMenu(<ManageSidebarUserMenu user={{ name: '张三' }} onSignOut={() => {}} fallbackText="CN" />)

    expect(triggerButton()).toHaveTextContent('CN')

    openMenu(triggerButton())
    // 触发态与菜单头部各有一处兜底
    expect(screen.getAllByText('CN')).toHaveLength(2)
  })

  it('avatar 为空且没传 fallbackText 时退回姓名首字母', () => {
    renderSidebarUserMenu(<ManageSidebarUserMenu user={user} onSignOut={() => {}} />)

    expect(triggerButton()).toHaveTextContent('张')
  })
})
