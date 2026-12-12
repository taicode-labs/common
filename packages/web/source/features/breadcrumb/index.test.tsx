import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { BreadcrumbOverride, useBreadcrumbContext } from './index.js'
import { BreadcrumbProvider } from './provider.js'

interface ProbeProps {
  label: string
}

interface DashboardProps {
  declared?: ReactNode
}

/** 把当前 context 值渲染出来，方便断言「卸载后复原成什么」 */
function Probe(props: ProbeProps) {
  const { items, description } = useBreadcrumbContext()

  return (
    <>
      <span data-testid={`items-${props.label}`}>{items.map(item => item.label).join('/')}</span>
      <span data-testid={`description-${props.label}`}>{description ?? '-'}</span>
    </>
  )
}

/** 直接改写 items 的写入方，模拟「布局层」等非 BreadcrumbOverride 的消费者 */
function LayoutWriter() {
  const { setItems } = useBreadcrumbContext()

  useEffect(() => {
    setItems([{ label: '布局声明' }])
  }, [setItems])

  return null
}

function itemsText(label = 'main') {
  return screen.getByTestId(`items-${label}`).textContent
}

function descriptionText(label = 'main') {
  return screen.getByTestId(`description-${label}`).textContent
}

function Dashboard(props: DashboardProps) {
  return (
    <BreadcrumbProvider>
      <Probe label="main" />
      {props.declared}
    </BreadcrumbProvider>
  )
}

describe('BreadcrumbProvider / useBreadcrumbContext', () => {
  it('provider 外调用 useBreadcrumbContext 时抛出明确错误', () => {
    // React 会把渲染期抛出的错误再打一遍到 console.error，这里静音避免污染输出
    const originalError = console.error
    console.error = () => {}
    try {
      expect(() => render(<Probe label="orphan" />)).toThrow(/BreadcrumbProvider/)
    } finally {
      console.error = originalError
    }
  })

  it('初始值为空数组与 undefined description', () => {
    render(<Dashboard />)

    expect(itemsText()).toBe('')
    expect(descriptionText()).toBe('-')
  })
})

describe('BreadcrumbOverride 挂载 / 卸载', () => {
  it('挂载时写入 items 与 description，卸载后复原', () => {
    const { rerender } = render(
      <Dashboard
        declared={<BreadcrumbOverride items={[{ label: '用户管理' }, { label: '张三' }]} description="该用户的详情" />}
      />,
    )

    expect(itemsText()).toBe('用户管理/张三')
    expect(descriptionText()).toBe('该用户的详情')

    rerender(<Dashboard />)

    expect(itemsText()).toBe('')
    expect(descriptionText()).toBe('-')
  })

  it('连续切换不同声明时不残留上一条', () => {
    const { rerender } = render(<Dashboard declared={<BreadcrumbOverride items={[{ label: '通知' }]} />} />)
    expect(itemsText()).toBe('通知')

    rerender(<Dashboard declared={<BreadcrumbOverride items={[{ label: '发布' }, { label: 'v1.2.0' }]} />} />)
    expect(itemsText()).toBe('发布/v1.2.0')

    rerender(<Dashboard />)
    expect(itemsText()).toBe('')
  })

  it('嵌套使用时内层卸载退回外层声明，外层卸载才清空', () => {
    const tree = (withInner: boolean) => (
      <BreadcrumbProvider>
        <Probe label="main" />
        <BreadcrumbOverride items={[{ label: '外层' }]} />
        {withInner ? <BreadcrumbOverride items={[{ label: '内层' }]} /> : null}
      </BreadcrumbProvider>
    )

    const { rerender } = render(tree(true))
    expect(itemsText()).toBe('内层')

    rerender(tree(false))
    expect(itemsText()).toBe('外层')

    rerender(<BreadcrumbProvider><Probe label="main" /></BreadcrumbProvider>)
    expect(itemsText()).toBe('')
  })

  it('卸载时不清掉别人后来写入的值', () => {
    const tree = (withDeclared: boolean, withWriter: boolean) => (
      <BreadcrumbProvider>
        <Probe label="main" />
        {withDeclared ? <BreadcrumbOverride items={[{ label: '页面声明' }]} /> : null}
        {withWriter ? <LayoutWriter /> : null}
      </BreadcrumbProvider>
    )

    const { rerender } = render(tree(true, false))
    expect(itemsText()).toBe('页面声明')

    // 布局层后来改写了 items，此时页面声明卸载不应把它清掉
    rerender(tree(true, true))
    expect(itemsText()).toBe('布局声明')

    rerender(tree(false, true))
    expect(itemsText()).toBe('布局声明')
  })

  it('items 内容不变但引用变化时不重挂（内联数组的常见形态）', () => {
    const { rerender } = render(<Dashboard declared={<BreadcrumbOverride items={[{ label: '同名页' }]} />} />)
    expect(itemsText()).toBe('同名页')

    rerender(<Dashboard declared={<BreadcrumbOverride items={[{ label: '同名页' }]} />} />)
    expect(itemsText()).toBe('同名页')
  })
})
