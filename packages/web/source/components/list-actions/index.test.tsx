import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PencilIcon, PlusIcon, TrashIcon } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ListAction, ListActions, ResponsiveActionButton } from './index.js'

const originalInnerWidth = window.innerWidth

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

afterEach(() => {
  setViewportWidth(originalInnerWidth)
  vi.restoreAllMocks()
})

describe('ResponsiveActionButton', () => {
  it('在桌面展示文案，窄屏收起为等宽图标按钮', () => {
    const onClick = vi.fn()
    render(
      <ResponsiveActionButton
        icon={<PlusIcon />}
        label="新建用户"
        onClick={onClick}
      />
    )

    const button = screen.getByRole('button', { name: '新建用户' })
    expect(button).toHaveClass(
      'w-(--control-sm)',
      'px-0',
      'md:w-auto',
      'md:px-2.5',
    )
    expect(screen.getByText('新建用户')).toHaveClass('sr-only', 'md:not-sr-only')

    button.click()
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('ListActions', () => {
  it('桌面端保留图标加文字的操作行', () => {
    setViewportWidth(1024)
    render(
      <ListActions>
        <ListAction icon={<PencilIcon />} label="编辑" onClick={() => {}} />
        <ListAction icon={<TrashIcon />} label="删除" onClick={() => {}} tone="danger" />
      </ListActions>,
    )

    expect(screen.getByRole('button', { name: '编辑' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '更多操作' })).not.toBeInTheDocument()
  })

  it('移动端单个操作收成图标按钮', () => {
    setViewportWidth(390)
    render(
      <ListActions>
        <ListAction icon={<PencilIcon />} label="编辑" onClick={() => {}} />
      </ListActions>,
    )

    expect(screen.getByRole('button', { name: '编辑' })).toBeInTheDocument()
    expect(screen.queryByText('编辑')).not.toBeInTheDocument()
  })

  it('移动端多个操作收进菜单，并保留危险操作语义', () => {
    setViewportWidth(390)
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    render(
      <ListActions>
        <ListAction icon={<PencilIcon />} label="编辑" onClick={onEdit} />
        <ListAction icon={<TrashIcon />} label="删除" tone="danger" onClick={onDelete} />
      </ListActions>,
    )

    fireEvent.keyDown(screen.getByRole('button', { name: '更多操作' }), { key: 'Enter' })

    const deleteItem = screen.getByRole('menuitem', { name: '删除' })
    expect(deleteItem).toHaveAttribute('data-variant', 'destructive')
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })
})
