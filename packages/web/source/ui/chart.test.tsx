import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import {
  ChartEmpty,
  ChartLegendContent,
  ChartProvider,
  ChartTooltipContent,
  useChartSeriesVisibility,
  type ChartConfig,
} from './chart.js'

const config: ChartConfig = {
  latencyMs: {
    label: '原始延迟',
    color: 'var(--chart-cat-1)',
    valueFormatter: (value) => `${Number(value).toFixed(1)} ms`,
  },
  gatewayLatencyMs: {
    label: '网关延迟',
    color: 'var(--chart-cat-2)',
    unit: 'ms',
    fractionDigits: 1,
  },
  successRate: {
    label: '成功率',
    color: 'var(--chart-cat-3)',
    unit: '%',
    fractionDigits: 1,
  },
}

describe('chart primitives', () => {
  it('provides a shared empty state for chart cards', () => {
    render(<ChartEmpty label="暂无样本" />)
    expect(screen.getByText('暂无样本')).toHaveClass('h-[248px]')
  })

  it('tracks hidden series without removing them from the legend', () => {
    const { result } = renderHook(() => useChartSeriesVisibility(['latencyMs']))

    expect(result.current.isVisible('latencyMs')).toBe(false)
    expect(result.current.isVisible('gatewayLatencyMs')).toBe(true)

    act(() => { result.current.toggle('gatewayLatencyMs') })
    expect(result.current.hiddenKeys).toEqual(new Set(['latencyMs', 'gatewayLatencyMs']))

    act(() => { result.current.show('latencyMs') })
    expect(result.current.isVisible('latencyMs')).toBe(true)

    act(() => { result.current.reset() })
    expect(result.current.hiddenKeys.size).toBe(0)
  })

  it('keeps the interactive legend callback narrowed to series keys', () => {
    const onToggle = vi.fn<(key: string) => void>()

    render(
      <ChartProvider config={config}>
        <ChartLegendContent
          series={[{ key: 'latencyMs' }]}
          onToggle={(key) => onToggle(key)}
        />
      </ChartProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: '隐藏原始延迟' }))
    expect(onToggle).toHaveBeenCalledWith('latencyMs')
  })

  it('renders series labels and formatted values in the tooltip', () => {
    render(
      <ChartProvider config={config}>
        <ChartTooltipContent
          active
          label="请求 5"
          payload={[
            {
              dataKey: 'latencyMs',
              name: 'latencyMs',
              type: 'line',
              value: 305,
              color: 'var(--chart-cat-1)',
            },
            {
              dataKey: 'successRate',
              name: 'successRate',
              type: 'line',
              value: 99.5,
              color: 'var(--chart-cat-3)',
            },
            {
              dataKey: 'gatewayLatencyMs',
              name: 'gatewayLatencyMs',
              type: 'line',
              value: 0,
              color: 'var(--chart-cat-2)',
            },
          ]}
        />
      </ChartProvider>,
    )

    expect(screen.getByText('请求 5')).toBeInTheDocument()
    expect(screen.getByText('原始延迟')).toBeInTheDocument()
    expect(screen.getByText('305.0 ms')).toBeInTheDocument()
    expect(screen.getByText('成功率')).toBeInTheDocument()
    expect(screen.getByText('99.5%')).toBeInTheDocument()
    expect(screen.getByText('网关延迟')).toBeInTheDocument()
    expect(screen.getByText('0.0 ms')).toBeInTheDocument()
  })

  it('keeps hidden series visible and toggleable in the shared legend', () => {
    const onToggle = vi.fn()
    render(
      <ChartProvider config={config}>
        <ChartLegendContent
          series={[
            { key: 'latencyMs', color: 'var(--chart-cat-1)' },
            { key: 'gatewayLatencyMs', color: 'var(--chart-cat-2)' },
          ]}
          hiddenKeys={new Set(['gatewayLatencyMs'])}
          onToggle={onToggle}
        />
      </ChartProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: '隐藏原始延迟' }))
    fireEvent.click(screen.getByRole('button', { name: '显示网关延迟' }))

    expect(onToggle).toHaveBeenNthCalledWith(1, 'latencyMs')
    expect(onToggle).toHaveBeenNthCalledWith(2, 'gatewayLatencyMs')
  })
})
