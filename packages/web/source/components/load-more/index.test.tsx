import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { LoadMore } from './index.js'

describe('LoadMore', () => {
  it('显示累计条数并触发加载更多', () => {
    const onLoadMore = vi.fn()
    render(<LoadMore loaded={20} hasMore onLoadMore={onLoadMore} />)

    expect(screen.getByText('已加载 20 条')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }))
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('加载中禁用按钮，到底后不再显示按钮', () => {
    const { rerender } = render(<LoadMore loaded={20} hasMore loading onLoadMore={() => undefined} />)

    expect(screen.getByRole('button', { name: '加载中…' })).toBeDisabled()

    rerender(<LoadMore loaded={40} hasMore={false} onLoadMore={() => undefined} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('已全部加载')).toBeInTheDocument()
  })
})
