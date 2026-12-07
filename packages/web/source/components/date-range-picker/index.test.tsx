import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { WebI18nProvider } from '../../core/builtin/i18n/index.js'
import { DateRangePicker } from './date-range-picker.js'
import { DateRangePresetSelect } from './date-range-preset-select.js'

beforeAll(() => {
  if (typeof ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as typeof ResizeObserver
  }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DateRangePicker', () => {
  it('隐藏超过最大跨度的预设，并在点选预设后提交完整范围', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 3, 10, 30))

    const onChange = vi.fn()
    const onClose = vi.fn()
    render(
      <DateRangePicker
        value={undefined}
        onChange={onChange}
        onClose={onClose}
        maxDays={7}
        presets={[
          { days: 7, label: '最近 7 天' },
          { days: 30, label: '最近 30 天' },
        ]}
      />,
    )

    expect(screen.queryByRole('button', { name: '最近 30 天' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '最近 7 天' }))

    expect(onChange).toHaveBeenCalledTimes(1)
    const range = onChange.mock.calls[0]?.[0] as { from: Date; to: Date }
    expect(range.from.getFullYear()).toBe(2026)
    expect(range.from.getMonth()).toBe(10)
    expect(range.from.getDate()).toBe(27)
    expect(range.to.getDate()).toBe(3)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('没有选择范围时应用按钮不可用', () => {
    render(<DateRangePicker value={undefined} onChange={vi.fn()} presets={false} />)
    expect(screen.getByRole('button', { name: '应用' })).toBeDisabled()
  })

  it('打开时展示选中范围所在的月份，而不是当月', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 3, 10, 30))

    render(
      <DateRangePicker
        value={{ from: new Date(2026, 10, 27), to: new Date(2026, 11, 3) }}
        onChange={vi.fn()}
        presets={false}
        disableFuture
      />,
    )

    expect(screen.getAllByText(/2026年11月/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/2026年12月/)).not.toBeInTheDocument()
  })

  it('外部改动 value 时同步草稿摘要', () => {
    const { rerender } = render(
      <DateRangePicker
        value={{ from: new Date(2026, 10, 27), to: new Date(2026, 11, 3) }}
        onChange={vi.fn()}
        presets={false}
      />,
    )
    expect(screen.getByText(/2026\/11\/27/)).toBeInTheDocument()

    rerender(
      <DateRangePicker
        value={{ from: new Date(2026, 11, 1), to: new Date(2026, 11, 2) }}
        onChange={vi.fn()}
        presets={false}
      />,
    )
    expect(screen.getByText(/2026\/12\/01/)).toBeInTheDocument()
    expect(screen.queryByText(/2026\/11\/27/)).not.toBeInTheDocument()
  })

  it('已有完整范围时，单次点击只重选起点，不立即提交', () => {
    const onChange = vi.fn()
    render(
      <DateRangePicker
        value={{ from: new Date(2026, 10, 24), to: new Date(2026, 11, 3) }}
        onChange={onChange}
        presets={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /2026年11月20日/ }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('默认提供今天 / 本月 / 上月等快捷范围', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 3, 10, 30))
    const onChange = vi.fn()
    render(<DateRangePicker value={undefined} onChange={onChange} />)

    for (const label of ['今天', '最近 7 天', '最近 30 天', '本月', '上月']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }

    fireEvent.click(screen.getByRole('button', { name: '上月' }))
    const range = onChange.mock.calls[0]?.[0] as { from: Date; to: Date }
    expect(range.from.getFullYear()).toBe(2026)
    expect(range.from.getMonth()).toBe(10)
    expect(range.from.getDate()).toBe(1)
    expect(range.to.getMonth()).toBe(10)
    expect(range.to.getDate()).toBe(30)
  })

  it('英文应用自动切换预设和日历语言', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 3, 10, 30))

    render(
      <WebI18nProvider config={{ defaultLocale: 'en-US' }}>
        <DateRangePicker value={undefined} onChange={vi.fn()} />
      </WebI18nProvider>,
    )

    expect(screen.getByRole('navigation', { name: 'Quick ranges' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getAllByText(/December 2026/).length).toBeGreaterThan(0)
  })
})

describe('DateRangePresetSelect', () => {
  it('使用同一选中态切换固定统计区间', () => {
    const onChange = vi.fn()
    render(
      <DateRangePresetSelect
        value="7d"
        options={[
          { value: '7d', label: '7 天', days: 7 },
          { value: '30d', label: '30 天', days: 30 },
        ]}
        onChange={onChange}
        ariaLabel="时间范围"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '时间范围' }))
    fireEvent.click(screen.getByRole('option', { name: '30 天' }))
    expect(onChange).toHaveBeenCalledWith('30d')
  })
})
