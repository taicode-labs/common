import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { InboxIcon } from 'lucide-react'
import { describe, expect, it, vi } from 'vitest'

import { EmptyView } from './empty-view.js'

describe('EmptyView', () => {
  it('渲染统一下来的图标、标题、说明与下一步动作', () => {
    const onClick = vi.fn()
    const { container } = render(
      <EmptyView
        icon={<InboxIcon />}
        title="暂无消息"
        description="发送给你的站内消息会出现在这里。"
        action={{ label: '刷新', onClick }}
      />,
    )

    expect(screen.getByText('暂无消息')).toBeInTheDocument()
    expect(screen.getByText('发送给你的站内消息会出现在这里。')).toBeInTheDocument()
    expect(container.querySelector('[data-slot="empty-view-icon"]')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('本身不持有卡片表面，避免嵌进容器时出现多层边框', () => {
    const { container } = render(<EmptyView title="暂无数据" />)

    const view = container.querySelector('[data-slot="empty-view"]')
    expect(view).not.toHaveClass('bg-card')
    expect(view).not.toHaveClass('rounded-lg')
    expect(view).not.toHaveClass('shadow-(--shadow-card)')
  })
})
