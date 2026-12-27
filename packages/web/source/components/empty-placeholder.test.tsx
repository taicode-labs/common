import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EmptyPlaceholder } from './empty-placeholder.js'

describe('EmptyPlaceholder', () => {
  it('inline 只提供布局，不生成第二层卡片表面', () => {
    const { container } = render(
      <EmptyPlaceholder>
        <span>暂无内容</span>
      </EmptyPlaceholder>,
    )

    const placeholder = container.querySelector('[data-slot="empty-placeholder"]')
    expect(placeholder).toHaveAttribute('data-variant', 'inline')
    expect(placeholder).toHaveClass('flex', 'min-h-60')
    expect(placeholder).not.toHaveClass('surface-card')
    expect(placeholder).not.toHaveClass('bg-card')
    expect(placeholder).not.toHaveClass('shadow-(--shadow-card)')
    expect(screen.getByText('暂无内容')).toBeInTheDocument()
  })

  it('page 使用 SurfaceCardShell 作为唯一表面', () => {
    const { container } = render(
      <EmptyPlaceholder variant="page">
        <span>还没有内容</span>
      </EmptyPlaceholder>,
    )

    const placeholder = container.querySelector('[data-slot="empty-placeholder"]')
    expect(placeholder).toHaveAttribute('data-variant', 'page')
    expect(placeholder).toHaveClass('surface-card')
    expect(placeholder?.tagName).toBe('SECTION')
    expect(screen.getByText('还没有内容')).toBeInTheDocument()
  })
})
