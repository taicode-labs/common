import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { forwardRef } from 'react'

import type { NavItem } from '../../components/nav-main/index.js'
import { AppUserLayout } from './index.js'
import type { AppUserLayoutLinkProps } from './index.js'

const navItems: readonly NavItem[] = [
  { title: '概览', url: '/overview' },
  { title: '订单', url: '/orders' },
]

/** 记录渲染过的目标路径，用来断言 linkComponent 接管了所有链接 */
function makeLinkRecorder() {
  const tos: string[] = []

  const Link = forwardRef<HTMLAnchorElement, AppUserLayoutLinkProps>(function Link(props, ref) {
    tos.push(props.to)
    return (
      <a ref={ref} data-testid="custom-link" href={props.to} className={props.className}>
        {props.children}
      </a>
    )
  })

  return { Link, tos }
}

function headerOf(container: HTMLElement): HTMLElement {
  const header = container.querySelector('header')
  if (header === null) throw new Error('顶栏未渲染')
  return header
}

describe('AppUserLayout', () => {
  it("variant='minimal' 与 'standard' 产出不同顶栏形态", () => {
    const minimal = render(
      <AppUserLayout brand={<span>ACME</span>} navItems={navItems}>内容</AppUserLayout>,
    )
    // floating：外层是浮层（py-3），内层导航条是圆角胶囊
    expect(headerOf(minimal.container)).toHaveClass('py-3')
    expect(minimal.container.querySelector('nav')).toHaveClass('rounded-full')
    minimal.unmount()

    const standard = render(
      <AppUserLayout brand={<span>ACME</span>} variant="standard" navItems={navItems}>内容</AppUserLayout>,
    )
    // standard：整条顶栏带下边框，导航条不再是胶囊
    expect(headerOf(standard.container)).toHaveClass('border-b')
    expect(standard.container.querySelector('nav')).not.toHaveClass('rounded-full')
  })

  it('userNav 优先于 onSignIn 按钮', () => {
    const onSignIn = vi.fn()

    render(
      <AppUserLayout
        brand={<span>ACME</span>}
        onSignIn={onSignIn}
        userNav={<span data-testid="user-menu">张三</span>}
      >
        内容
      </AppUserLayout>,
    )

    // 桌面与移动端各渲染一份，故用 getAllBy*
    expect(screen.getAllByTestId('user-menu').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: '登录' })).not.toBeInTheDocument()
  })

  it('没有 userNav 时渲染登录按钮并回调 onSignIn', () => {
    const onSignIn = vi.fn()

    render(
      <AppUserLayout brand={<span>ACME</span>} onSignIn={onSignIn}>
        内容
      </AppUserLayout>,
    )

    const button = screen.getAllByRole('button', { name: '登录' })[0]
    button.click()

    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it('navItems 经 linkComponent 渲染，品牌默认指向 /', () => {
    const { Link, tos } = makeLinkRecorder()

    render(
      <AppUserLayout brand={<span>ACME</span>} navItems={navItems} linkComponent={Link}>
        内容
      </AppUserLayout>,
    )

    // 品牌链接先渲染，默认 '/'
    expect(tos[0]).toBe('/')
    // 顶栏导航走同一份 linkComponent，而不是侧栏的 NavMain
    expect(tos).toContain('/overview')
    expect(tos).toContain('/orders')
    expect(screen.getByRole('link', { name: '订单' })).toHaveAttribute('href', '/orders')
  })

  it('navItems 为空时不渲染导航', () => {
    const { container } = render(
      <AppUserLayout brand={<span>ACME</span>}>内容</AppUserLayout>,
    )

    expect(screen.queryByRole('link', { name: '概览' })).not.toBeInTheDocument()
    // 顶栏里只剩品牌与右侧动作两个槽，导航槽不渲染
    expect(headerOf(container).querySelector('nav')?.children).toHaveLength(2)
  })

  it("contentMaxWidth='6xl' 产出 max-w-6xl；默认 full 不加限制", () => {
    const limited = render(
      <AppUserLayout brand={<span>ACME</span>} contentMaxWidth="6xl">内容</AppUserLayout>,
    )
    expect(limited.container.querySelector('main')).toHaveClass('max-w-6xl')
    limited.unmount()

    const full = render(<AppUserLayout brand={<span>ACME</span>}>内容</AppUserLayout>)
    expect(full.container.querySelector('main')?.className).not.toMatch(/max-w-/)
  })

  it('footer 透传给 AppLayout', () => {
    render(
      <AppUserLayout brand={<span>ACME</span>} footer={<p>© ACME</p>}>
        内容
      </AppUserLayout>,
    )

    expect(screen.getByText('© ACME')).toBeInTheDocument()
  })
})
