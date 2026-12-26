import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageState } from './page-state.js'

describe('PageState', () => {
  it('renders loading status with the shared busy semantics', () => {
    render(<PageState status="loading" title="正在加载" description="请稍候" />)

    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'loading')
    expect(screen.getByText('正在加载')).toBeInTheDocument()
    expect(screen.getByText('请稍候')).toBeInTheDocument()
  })

  it('renders empty content and its action', () => {
    render(
      <PageState
        status="empty"
        title="暂无数据"
        description="稍后再试"
        action={{ label: '刷新', onClick: () => {} }}
      />,
    )

    const state = screen.getByText('暂无数据').closest('[data-slot="page-state"]')
    expect(state).toHaveAttribute('data-state', 'empty')
    expect(screen.getByRole('button', { name: '刷新' })).toBeInTheDocument()
  })
})
