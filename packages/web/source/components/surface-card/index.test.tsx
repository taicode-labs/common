import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { SurfaceCard, SurfaceCardBody, SurfaceCardHeader } from './index.js'

describe('SurfaceCard', () => {
  it('只由外壳持有外轮廓，标题条保持 40px', () => {
    const { container } = render(
      <SurfaceCard title="权限日志">
        <p>内容</p>
      </SurfaceCard>,
    )

    const shell = container.querySelector('section')
    const header = screen.getByText('权限日志').closest('header')
    const body = screen.getByText('内容').parentElement

    expect(shell).toHaveClass('surface-card', 'overflow-hidden')
    expect(header).toHaveClass('h-10')
    expect(header).not.toHaveClass('rounded-t-(--radius-ui-md)')
    expect(body).toHaveClass('bg-card')
    expect(body).not.toHaveClass('rounded-(--radius-ui-md)')
  })

  it('独立 Header / Body 仍复用同一套表面配方', () => {
    render(
      <section>
        <SurfaceCardHeader>标题</SurfaceCardHeader>
        <SurfaceCardBody>内容</SurfaceCardBody>
      </section>,
    )

    expect(screen.getByRole('banner')).toHaveClass('h-10', 'bg-(--cf-surface-elevated)')
    expect(screen.getByText('内容')).toHaveClass('border-t', 'bg-card')
  })
})
