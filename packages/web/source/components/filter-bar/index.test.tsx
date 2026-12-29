import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '../../core/builtin/i18n/index.js'
import { FilterBar } from './index.js'

import type { FilterFieldDefinition } from './index.js'

const originalInnerWidth = window.innerWidth

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

function fieldOf(overrides: Partial<FilterFieldDefinition> & Pick<FilterFieldDefinition, 'key' | 'label'>): FilterFieldDefinition {
  return {
    active: false,
    summary: '',
    renderEditor: () => null,
    ...overrides,
  }
}

describe('FilterBar', () => {
  afterEach(() => {
    setViewportWidth(originalInnerWidth)
    vi.restoreAllMocks()
  })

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

  it('英文应用使用组件内置英文文案', () => {
    render(
      <I18nProvider config={{ defaultLocale: 'en-US' }}>
        <FilterBar
          fields={[
            fieldOf({ key: 'keyword', label: 'Keyword', defaultActive: true }),
            fieldOf({ key: 'status', label: 'Status' }),
          ]}
        />
      </I18nProvider>,
    )

    expect(screen.getByText('Not provided')).toBeInTheDocument()
    expect(screen.getByText('Add condition')).toBeInTheDocument()
    expect(screen.getByLabelText('Remove "Keyword" condition')).toBeInTheDocument()
  })

  it('宽度测量层被裁切在 1px 盒内，不参与页面滚动宽度', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect(this: HTMLElement) {
      const width = this.dataset.filterViewport !== undefined
        ? 500
        : this.dataset.filterMeasureKind === 'chip'
          ? 120
          : 0
      return {
        x: 0,
        y: 0,
        top: 0,
        right: width,
        bottom: 32,
        left: 0,
        width,
        height: 32,
        toJSON: () => ({}),
      }
    })

    const { container } = render(
      <FilterBar
        fields={[fieldOf({ key: 'keyword', label: '关键词', defaultActive: true })]}
      />,
    )

    const measureLayer = await waitFor(() => {
      const layer = container.querySelector('[data-filter-measure-layer]')
      expect(layer).not.toBeNull()
      return layer
    })
    expect(measureLayer).toHaveClass('w-px', 'overflow-hidden')
    expect(measureLayer?.querySelector('[data-filter-measure-kind="chip"]')).toHaveClass('max-w-none')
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

  it('单行装不下的条件进入「更多」，仍可编辑和移除', async () => {
    const widths: Record<string, number> = {
      range: 160,
      model: 180,
      status: 140,
    }
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect(this: HTMLElement) {
      let width = 0
      if (this.dataset.filterViewport !== undefined) width = 500
      if (this.dataset.filterMeasureKind === 'chip') width = widths[this.dataset.filterMeasureKey ?? ''] ?? 0
      if (this.dataset.filterMeasureKind === 'add') width = 104
      if (this.dataset.filterMeasureKind === 'more') width = 80
      return {
        x: 0,
        y: 0,
        top: 0,
        right: width,
        bottom: 32,
        left: 0,
        width,
        height: 32,
        toJSON: () => ({}),
      }
    })

    const onRemove = vi.fn()
    const { container } = render(
      <FilterBar
        fields={[
          fieldOf({ key: 'range', label: '时间范围', pinned: true, summary: '近 7 天' }),
          fieldOf({ key: 'model', label: '模型', active: true, summary: 'gpt' }),
          fieldOf({ key: 'status', label: '状态', active: true, summary: '失败', onRemove }),
          fieldOf({ key: 'category', label: '分类' }),
        ]}
      />
    )

    await waitFor(() => {
      expect(container.querySelector('[data-filter-chip-key="range"]')).not.toBeNull()
      expect(container.querySelector('[data-filter-chip-key="model"]')).toBeNull()
      expect(container.querySelector('[data-filter-chip-key="status"]')).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: '更多条件，2 项未展开' }))
    const modelOverflowItem = document.querySelector<HTMLElement>('[data-filter-overflow-key="model"]')
    expect(modelOverflowItem).not.toBeNull()
    fireEvent.click(modelOverflowItem!)

    await waitFor(() => {
      expect(container.querySelector('[data-filter-chip-key="model"]')).not.toBeNull()
      expect(container.querySelector('[data-filter-chip-key="model"] button')).toHaveAttribute('aria-expanded', 'true')
    })

    fireEvent.click(screen.getByRole('button', { name: /更多条件/ }))
    fireEvent.click(await screen.findByLabelText('移除「状态」条件'))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('极窄宽度下优先保留「更多」入口', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect(this: HTMLElement) {
      let width = 0
      if (this.dataset.filterViewport !== undefined) width = 190
      if (this.dataset.filterMeasureKind === 'chip') width = 160
      if (this.dataset.filterMeasureKind === 'add') width = 104
      if (this.dataset.filterMeasureKind === 'more') width = 80
      return {
        x: 0,
        y: 0,
        top: 0,
        right: width,
        bottom: 32,
        left: 0,
        width,
        height: 32,
        toJSON: () => ({}),
      }
    })

    const { container } = render(
      <FilterBar
        fields={[
          fieldOf({ key: 'range', label: '时间范围', pinned: true, summary: '近 7 天' }),
          fieldOf({ key: 'model', label: '模型', active: true, summary: 'gpt' }),
          fieldOf({ key: 'category', label: '分类' }),
        ]}
      />
    )

    await waitFor(() => {
      expect(container.querySelector('[data-filter-chip-key="range"]')).toBeNull()
      expect(screen.getByRole('button', { name: '更多条件，2 项未展开' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '更多条件，2 项未展开' }))
    expect(document.querySelector('[data-filter-overflow-key="range"]')).not.toBeNull()
    expect(document.querySelector('[data-filter-overflow-key="model"]')).not.toBeNull()
  })

  it('移动端收成筛选项入口，在弹窗中编辑、添加和清除条件', () => {
    setViewportWidth(390)
    const onAdd = vi.fn()
    const onRemove = vi.fn()
    render(
      <FilterBar
        fields={[
          fieldOf({
            key: 'status',
            label: '状态',
            active: true,
            summary: '失败',
            onRemove,
            renderEditor: close => <button type="button" onClick={close}>完成编辑</button>,
          }),
          fieldOf({
            key: 'keyword',
            label: '关键词',
            onAdd,
            renderEditor: close => <button type="button" onClick={close}>填写关键词</button>,
          }),
        ]}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /筛选项/ }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('状态')).toBeInTheDocument()
    expect(screen.getByText('失败')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /关键词/ }))
    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '填写关键词' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '填写关键词' }))
    fireEvent.click(screen.getByRole('button', { name: '清除全部' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
