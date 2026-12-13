import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useCommandPalette } from '../../components/command-palette/index.js'
import { SidebarTrigger, useSidebar } from '../../ui/sidebar.js'
import { ManageLayout } from './index.js'

function CommandPaletteProbe() {
  const { isOpen } = useCommandPalette()
  return <div data-testid="cmd-probe">{isOpen ? 'open' : 'closed'}</div>
}

function SidebarProbe() {
  const { open, toggleSidebar } = useSidebar()

  return (
    <div data-testid="sidebar-probe" data-open={open ? 'true' : 'false'}>
      <button type="button" onClick={toggleSidebar}>切换侧栏</button>
    </div>
  )
}

function renderLayout(withCommandPalette = false) {
  return render(
    <ManageLayout
      sidebar={<div data-testid="sidebar">侧栏</div>}
      header={<div data-testid="header">顶栏</div>}
      commandPalette={withCommandPalette ? { commands: [] } : undefined}
    >
      <p>页面内容</p>
      {withCommandPalette && <CommandPaletteProbe />}
    </ManageLayout>,
  )
}

describe('ManageLayout', () => {
  beforeEach(() => {
    document.cookie = 'sidebar_state=; path=/; max-age=0'
  })

  it('渲染 sidebar / header / children', () => {
    renderLayout()

    expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('header')).toBeInTheDocument()
    expect(screen.getByText('页面内容')).toBeInTheDocument()
  })

  it('不传 commandPalette 时不包 provider', () => {
    renderLayout()

    expect(screen.queryByTestId('cmd-probe')).not.toBeInTheDocument()
  })

  it('传了 commandPalette 配置时自动挂载命令上下文', () => {
    renderLayout(true)

    expect(screen.getByTestId('cmd-probe')).toHaveTextContent('closed')
    expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('header')).toBeInTheDocument()
    expect(screen.getByText('页面内容')).toBeInTheDocument()
  })

  it('尺寸由 common 固定，业务不能覆盖侧栏宽度或顶栏高度', () => {
    const { container } = render(
      <ManageLayout
        sidebar={<div>侧栏</div>}
        header={<div>顶栏</div>}
      >
        <p>页面内容</p>
      </ManageLayout>,
    )

    const shell = container.firstElementChild as HTMLElement
    expect(shell.style.getPropertyValue('--sidebar-width')).toBe('var(--layout-sidebar-width)')
    expect(shell.style.getPropertyValue('--header-height')).toBe('')
  })

  it('内部管理侧栏状态：默认展开，切换后收起且不写 cookie', () => {
    const { rerender } = render(
      <ManageLayout sidebar={<div>侧栏</div>} header={<div>顶栏</div>}>
        <SidebarProbe />
      </ManageLayout>,
    )

    const probe = screen.getByTestId('sidebar-probe')
    expect(probe).toHaveAttribute('data-open', 'true')

    fireEvent.click(screen.getByText('切换侧栏'))
    expect(probe).toHaveAttribute('data-open', 'false')
    expect(document.cookie).not.toContain('sidebar_state')

    rerender(
      <ManageLayout sidebar={<div>侧栏</div>} header={<div>顶栏</div>}>
        <SidebarProbe />
      </ManageLayout>,
    )
    expect(screen.getByTestId('sidebar-probe')).toHaveAttribute('data-open', 'false')
  })

  it('固定渲染 SidebarTrigger', () => {
    render(
      <ManageLayout sidebar={<div>侧栏</div>} header={<SidebarTrigger />}>
        <SidebarProbe />
      </ManageLayout>,
    )

    const trigger = screen.getByRole('button', { name: /collapse sidebar/i })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(trigger).toHaveAttribute('aria-controls')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('sidebar-probe')).toHaveAttribute('data-open', 'false')

    const edgeTrigger = document.querySelector('[data-slot="manage-sidebar-edge-trigger"]')
    if (edgeTrigger === null) throw new Error('收起后应渲染边缘展开热区')
    fireEvent.click(edgeTrigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('sidebar-probe')).toHaveAttribute('data-open', 'true')
  })
})
