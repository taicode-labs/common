import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { SidebarProvider } from '../../ui/sidebar.js'
import { ManageHeader } from './index.js'

const breadcrumb = <span>面包屑</span>

/** 默认前导（`SidebarTrigger`）需要侧栏上下文 */
function renderHeader(node: React.ReactElement) {
  return render(<SidebarProvider>{node}</SidebarProvider>)
}

function headerElement() {
  const header = document.querySelector('header')
  if (header === null) throw new Error('header 未渲染')
  return header
}

describe('ManageHeader', () => {
  it('固定使用统一高度并吸顶', () => {
    renderHeader(<ManageHeader breadcrumb={breadcrumb} />)

    expect(headerElement()).toHaveClass('h-(--layout-header-height)')
    expect(headerElement()).toHaveClass('sticky', 'top-0', 'z-10')
  })

  it('leading 默认渲染 SidebarTrigger', () => {
    renderHeader(<ManageHeader breadcrumb={breadcrumb} />)

    const trigger = headerElement().querySelector('[data-slot="sidebar-trigger"]')
    expect(trigger).not.toBeNull()
  })

  it('传入 leading 时渲染传入内容，不再渲染 SidebarTrigger', () => {
    render(
      <ManageHeader breadcrumb={breadcrumb} leading={<span>自定义前导</span>} />,
    )

    expect(screen.getByText('自定义前导')).toBeInTheDocument()
    expect(headerElement().querySelector('[data-slot="sidebar-trigger"]')).toBeNull()
  })

  it('渲染 breadcrumb 与 actions', () => {
    renderHeader(
      <ManageHeader
        breadcrumb={breadcrumb}
        actions={<button type="button">搜索</button>}
      />,
    )

    expect(screen.getByText('面包屑')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '搜索' })).toBeInTheDocument()
  })

})
