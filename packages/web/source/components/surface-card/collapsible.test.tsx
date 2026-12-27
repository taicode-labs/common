import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { CollapsibleSurface } from './index.js'

describe('CollapsibleSurface', () => {
  it('keeps the header geometry stable and animates the mounted content region', () => {
    const { container } = render(
      <CollapsibleSurface title="延迟拆分诊断" description="本次运行的趋势">
        <p>诊断内容</p>
      </CollapsibleSurface>,
    )

    const header = container.querySelector('[data-slot="surface-card-header"]')
    const content = container.querySelector('[data-slot="collapsible-surface-content"]')
    const inner = container.querySelector('[data-slot="collapsible-surface-content-inner"]')
    const body = container.querySelector('[data-slot="surface-card-body"]')
    const trigger = screen.getByRole('button', { name: /展开/ })

    expect(header).toHaveClass('h-11', 'pb-2', '-mb-2')
    const closedHeaderClassName = header?.className
    expect(content).toHaveAttribute('data-state', 'closed')
    expect(content).toHaveAttribute('aria-hidden', 'true')
    expect(content).toHaveClass('overflow-hidden', 'grid-rows-[0fr]', 'opacity-0')
    expect(content).not.toHaveClass('-mt-2', 'pt-2')
    expect(inner).not.toHaveClass('overflow-hidden')
    expect(body).toHaveClass('rounded-t-(--radius-ui-lg)', 'pt-4')
    expect(body).not.toHaveClass('-mt-2')
    expect(screen.getByText('诊断内容')).toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveAttribute('aria-controls', content?.id)

    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(trigger).toHaveAccessibleName(/收起/)
    expect(header?.className).toBe(closedHeaderClassName)
    expect(content).toHaveAttribute('data-state', 'open')
    expect(content).toHaveAttribute('aria-hidden', 'false')
    expect(content).toHaveClass('grid-rows-[1fr]', 'opacity-100')
  })

  it('supports controlled state and reports every toggle intent', () => {
    const onOpenChange = vi.fn<(open: boolean) => void>()
    render(
      <CollapsibleSurface
        title="完整测量数据"
        open={false}
        onOpenChange={onOpenChange}
      >
        <p>受控内容</p>
      </CollapsibleSurface>,
    )

    const trigger = screen.getByRole('button', { name: /展开/ })
    fireEvent.click(trigger)

    expect(onOpenChange).toHaveBeenCalledWith(true)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps toolbar and actions outside the toggle button', () => {
    const { container } = render(
      <CollapsibleSurface
        title="延迟拆分诊断"
        toolbar={<button type="button">均值</button>}
        actions={<button type="button">更多</button>}
      >
        <p>内容</p>
      </CollapsibleSurface>,
    )

    expect(screen.getByRole('button', { name: '均值' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '更多' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /展开/ })).toBeInTheDocument()
    expect(container.querySelectorAll('button button')).toHaveLength(0)
  })

  it('点击整条标题区域即可展开，同时保留工具条自身交互', () => {
    const toolbarClick = vi.fn()
    render(
      <CollapsibleSurface
        title="延迟拆分诊断"
        toolbar={<button type="button" onClick={toolbarClick}>均值</button>}
      >
        <p>内容</p>
      </CollapsibleSurface>,
    )

    const trigger = screen.getByRole('button', { name: /展开/ })
    fireEvent.click(screen.getByText('延迟拆分诊断'))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByRole('button', { name: '均值' }))
    expect(toolbarClick).toHaveBeenCalledTimes(1)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
})
