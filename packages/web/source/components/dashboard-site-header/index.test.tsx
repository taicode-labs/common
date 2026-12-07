import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { SidebarProvider } from '../../ui/sidebar.js'
import { DashboardSiteHeader } from './index.js'

const breadcrumb = <span>面包屑</span>

/** `height` 默认档 + 默认前导（`SidebarTrigger`）需要侧栏上下文 */
function renderHeader(node: React.ReactElement) {
  return render(<SidebarProvider>{node}</SidebarProvider>)
}

function headerElement() {
  const header = document.querySelector('header')
  if (header === null) throw new Error('header 未渲染')
  return header
}

describe('DashboardSiteHeader', () => {
  it("height='layout' 与 'h-12' 产出不同高度", () => {
    const { unmount } = renderHeader(
      <DashboardSiteHeader breadcrumb={breadcrumb} height="layout" />,
    )
    expect(headerElement()).toHaveClass('h-(--layout-header-height)')
    expect(headerElement()).not.toHaveClass('h-12')
    unmount()

    renderHeader(<DashboardSiteHeader breadcrumb={breadcrumb} height="h-12" />)
    expect(headerElement()).toHaveClass('h-12')
    expect(headerElement()).not.toHaveClass('h-(--layout-header-height)')
  })

  it("height 默认是 'layout'", () => {
    renderHeader(<DashboardSiteHeader breadcrumb={breadcrumb} />)

    expect(headerElement()).toHaveClass('h-(--layout-header-height)')
  })

  it('sticky 开关切换吸顶 class', () => {
    const { unmount } = renderHeader(<DashboardSiteHeader breadcrumb={breadcrumb} />)
    expect(headerElement()).toHaveClass('sticky', 'top-0', 'z-10')
    unmount()

    renderHeader(<DashboardSiteHeader breadcrumb={breadcrumb} sticky={false} />)
    expect(headerElement()).not.toHaveClass('sticky')
    expect(headerElement()).not.toHaveClass('top-0')
  })

  it('leading 默认渲染 SidebarTrigger', () => {
    renderHeader(<DashboardSiteHeader breadcrumb={breadcrumb} />)

    const trigger = headerElement().querySelector('[data-slot="sidebar-trigger"]')
    expect(trigger).not.toBeNull()
  })

  it('传入 leading 时渲染传入内容，不再渲染 SidebarTrigger', () => {
    render(
      <DashboardSiteHeader breadcrumb={breadcrumb} leading={<span>自定义前导</span>} />,
    )

    expect(screen.getByText('自定义前导')).toBeInTheDocument()
    expect(headerElement().querySelector('[data-slot="sidebar-trigger"]')).toBeNull()
  })

  it('渲染 breadcrumb 与 actions', () => {
    renderHeader(
      <DashboardSiteHeader
        breadcrumb={breadcrumb}
        actions={<button type="button">搜索</button>}
      />,
    )

    expect(screen.getByText('面包屑')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '搜索' })).toBeInTheDocument()
  })

  it('className 追加到 header 上，可以覆盖内边距', () => {
    renderHeader(<DashboardSiteHeader breadcrumb={breadcrumb} className="md:px-6" />)

    expect(headerElement()).toHaveClass('px-4', 'md:px-6')
  })
})
