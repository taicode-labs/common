import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { SurfaceCard, SurfaceCardBody, SurfaceCardHeader, SurfaceCardShell } from './index.js'

describe('SurfaceCard', () => {
  it('只由外壳持有外轮廓，标题条保持 44px 并形成内容接缝', () => {
    const { container } = render(
      <SurfaceCard title="权限日志">
        <p>内容</p>
      </SurfaceCard>,
    )

    const shell = container.querySelector('section')
    const header = screen.getByText('权限日志').closest('header')
    const body = screen.getByText('内容').parentElement

    expect(shell).toHaveClass('surface-card', 'overflow-hidden')
    expect(header).toHaveClass('h-11', 'pb-2', '-mb-2')
    expect(header).not.toHaveClass('rounded-t-(--radius-ui-lg)')
    expect(body).toHaveClass('bg-card')
    expect(body).toHaveClass('rounded-t-(--radius-ui-lg)', 'border-t', 'pt-4')
    expect(body).not.toHaveClass('-mt-2')
    expect(body).not.toHaveClass('rounded-b-(--radius-ui-lg)')
  })

  it('独立 Header / Body 仍复用同一套表面配方', () => {
    render(
      <section>
        <SurfaceCardHeader>标题</SurfaceCardHeader>
        <SurfaceCardBody>内容</SurfaceCardBody>
      </section>,
    )

    expect(screen.getByRole('banner')).toHaveClass('h-11', 'bg-(--cf-surface-elevated)')
    expect(screen.getByText('内容')).toHaveClass('border-t', 'bg-card')
  })

  it('没有标题条的内容面保持普通内边距，不产生负外边距', () => {
    render(<SurfaceCardBody>内容</SurfaceCardBody>)

    expect(screen.getByText('内容')).not.toHaveClass('-mt-2', 'rounded-t-(--radius-ui-lg)')
    expect(screen.getByText('内容')).toHaveClass('px-4', 'py-4')
  })

  it('没有标题需求时不渲染空的 SurfaceCardHeader', () => {
    const { container } = render(
      <SurfaceCard>
        <p>内容</p>
      </SurfaceCard>,
    )

    const body = screen.getByText('内容').parentElement
    expect(container.querySelector('[data-slot="surface-card-header"]')).not.toBeInTheDocument()
    expect(body).toHaveAttribute('data-slot', 'surface-card-body')
    expect(body).not.toHaveClass('-mt-2', 'rounded-t-(--radius-ui-lg)')
    expect(body).toHaveClass('px-4', 'py-4')
  })

  it('独立内容卡使用公共内边距，不在业务侧重复间距类', () => {
    const { container } = render(
      <>
        <SurfaceCardShell padding="default">默认</SurfaceCardShell>
        <SurfaceCardShell padding="compact">紧凑</SurfaceCardShell>
        <SurfaceCard bare padding="compact">裸卡</SurfaceCard>
      </>
    )

    const sections = container.querySelectorAll('section')
    expect(sections[0]).toHaveClass('p-4')
    expect(sections[1]).toHaveClass('px-4', 'py-3')
    expect(sections[2]).toHaveClass('px-4', 'py-3')
  })
})
