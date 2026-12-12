import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useCommandPalette } from '../../components/command-palette/index.js'
import { useBreadcrumbContext } from '../../features/breadcrumb/index.js'
import { ManageLayout } from './index.js'

/** 探针：`useBreadcrumbContext` 在 provider 外会直接抛错，能渲染出来就说明 provider 在 */
function BreadcrumbProbe() {
  const { items, setItems } = useBreadcrumbContext()

  return (
    <div data-testid="breadcrumb-probe">
      <span data-testid="breadcrumb-count">{items.length}</span>
      <button type="button" onClick={() => setItems([{ label: '首页', to: '/' }])}>
        写入面包屑
      </button>
    </div>
  )
}

function CommandPaletteProbe() {
  const { isOpen } = useCommandPalette()
  return <div data-testid="cmd-probe">{isOpen ? 'open' : 'closed'}</div>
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
  it('渲染 sidebar / header / children', () => {
    renderLayout()

    expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('header')).toBeInTheDocument()
    expect(screen.getByText('页面内容')).toBeInTheDocument()
  })

  it('内部提供 BreadcrumbProvider', () => {
    render(
      <ManageLayout sidebar={<div>侧栏</div>} header={<div>顶栏</div>}>
        <BreadcrumbProbe />
      </ManageLayout>,
    )

    // 探针能渲染即证明 context 存在（hook 在 provider 外会抛错）
    expect(screen.getByTestId('breadcrumb-probe')).toBeInTheDocument()
    expect(screen.getByTestId('breadcrumb-count')).toHaveTextContent('0')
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

  it('sidebarWidth / headerHeight 经 ManageShell 落到 CSS 变量上', () => {
    const { container } = render(
      <ManageLayout
        sidebar={<div>侧栏</div>}
        header={<div>顶栏</div>}
        sidebarWidth={18}
        headerHeight={14}
      >
        <p>页面内容</p>
      </ManageLayout>,
    )

    const shell = container.firstElementChild as HTMLElement
    expect(shell.style.getPropertyValue('--sidebar-width')).toBe('calc(var(--spacing) * 18)')
    expect(shell.style.getPropertyValue('--header-height')).toBe('calc(var(--spacing) * 14)')
  })
})
