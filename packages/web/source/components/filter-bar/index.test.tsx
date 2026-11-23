import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { FilterBar } from './index.js'

import type { FilterFieldDef } from './index.js'

function fieldOf(overrides: Partial<FilterFieldDef> & Pick<FilterFieldDef, 'key' | 'label'>): FilterFieldDef {
  return {
    active: false,
    summary: '',
    renderEditor: () => null,
    ...overrides,
  }
}

describe('FilterBar', () => {
  it('只渲染常驻、默认激活、已激活与正在编辑的条件', () => {
    render(
      <FilterBar
        fields={[
          fieldOf({ key: 'range', label: '时间范围', pinned: true, summary: '近 7 天' }),
          fieldOf({ key: 'keyword', label: '关键词', defaultActive: true }),
          fieldOf({ key: 'model', label: '模型', active: true, summary: 'gpt' }),
          fieldOf({ key: 'status', label: '状态' }),
        ]}
      />
    )

    expect(screen.getByText('时间范围')).toBeInTheDocument()
    expect(screen.getByText('关键词')).toBeInTheDocument()
    expect(screen.getByText('待填写')).toBeInTheDocument()
    expect(screen.getByText('模型')).toBeInTheDocument()
    expect(screen.queryByText('状态')).not.toBeInTheDocument()
  })

  it('常驻字段没有移除按钮，其余条件可以移除并回调', () => {
    const onRemove = vi.fn()
    const range = fieldOf({ key: 'range', label: '时间范围', pinned: true, summary: '近 7 天' })
    const model = fieldOf({ key: 'model', label: '模型', active: true, summary: 'gpt', onRemove })

    const { rerender } = render(<FilterBar fields={[range, model]} />)

    expect(screen.queryByLabelText('移除「时间范围」条件')).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('移除「模型」条件'))

    expect(onRemove).toHaveBeenCalledTimes(1)

    // 条件值由业务侧持有：onRemove 把 active 置回 false 后 chip 才消失
    rerender(<FilterBar fields={[range, { ...model, active: false }]} />)

    expect(screen.queryByText('模型')).not.toBeInTheDocument()
  })

  it('defaultActive 条件移除后不会立刻弹回来', () => {
    render(
      <FilterBar
        fields={[fieldOf({ key: 'keyword', label: '关键词', defaultActive: true })]}
      />
    )

    fireEvent.click(screen.getByLabelText('移除「关键词」条件'))

    expect(screen.queryByText('关键词')).not.toBeInTheDocument()
    expect(screen.getByText('添加条件')).toBeInTheDocument()
  })

  it('没有条件时显示 emptyText', () => {
    render(
      <FilterBar
        fields={[fieldOf({ key: 'model', label: '模型' })]}
        emptyText="全部任务"
      />
    )

    expect(screen.getByText('全部任务')).toBeInTheDocument()
  })
})
