import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ComponentType, ReactNode } from 'react'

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

interface FakeCommandPaletteProps {
  children?: ReactNode
}

/** 假的命令面板 provider 组件：把自己收到的 children 原样渲染，方便断言语义 */
function FakeCommandPalette(props: FakeCommandPaletteProps) {
  return <div data-testid="cmd">{props.children}</div>
}

interface CommandPaletteComponentProps {
  children: ReactNode
}

type CommandPaletteComponent = ComponentType<CommandPaletteComponentProps>

function renderLayout(commandPalette?: CommandPaletteComponent) {
  return render(
    <ManageLayout
      sidebar={<div data-testid="sidebar">侧栏</div>}
      header={<div data-testid="header">顶栏</div>}
      commandPalette={commandPalette}
    >
      <p>页面内容</p>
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

    expect(screen.queryByTestId('cmd')).not.toBeInTheDocument()
  })

  it('传了 commandPalette 组件时把 shell 塞进它的 children', () => {
    renderLayout(FakeCommandPalette)

    const palette = screen.getByTestId('cmd')
    // 壳侧栏/顶栏/内容都在 provider 内部，否则页面拿不到命令上下文
    expect(palette).toContainElement(screen.getByTestId('sidebar'))
    expect(palette).toContainElement(screen.getByTestId('header'))
    expect(palette).toContainElement(screen.getByText('页面内容'))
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
