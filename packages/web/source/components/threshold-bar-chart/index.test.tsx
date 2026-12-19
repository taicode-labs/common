import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ThresholdBarChart } from './index.js'

describe('ThresholdBarChart', () => {
  it('renders the empty state with the requested height', () => {
    render(
      <ThresholdBarChart
        title="目标网关可用性"
        description="最近 7 天"
        data={[]}
        emptyLabel="暂无数据"
        ariaLabel="暂无可用性数据"
        height={120}
      />,
    )

    expect(screen.getByText('目标网关可用性')).toBeInTheDocument()
    expect(screen.getByText('暂无数据')).toHaveStyle({ height: '120px' })
  })

  it('maps generic data, legend, footer, and tooltip metadata', () => {
    const domain = vi.fn((values: readonly number[]) => [0, Math.max(100, ...values)] as const)
    render(
      <ThresholdBarChart
        title="服务可用性"
        description="最近 7 天"
        descriptionTitle="完整口径说明"
        footerLabel="全部请求成功率"
        footerTitle="footer 说明"
        data={[
          {
            key: 'a',
            axisLabel: '12/18',
            tooltipLabel: '12/18 00:00',
            value: null,
            tone: 'empty',
            tooltipRows: [{ label: '可用性', value: '无数据' }],
          },
          {
            key: 'b',
            axisLabel: '12/19',
            tooltipLabel: '12/19 00:00',
            value: 98.8,
            tone: 'success',
          },
        ]}
        legend={[
          { tone: 'success', range: '≥ 99%', label: '正常' },
          { tone: 'empty', label: '无数据' },
        ]}
        valueLabel="可用性"
        domain={domain}
        emptyLabel="暂无数据"
        ariaLabel="服务可用性柱状趋势"
      />,
    )

    expect(screen.getByTitle('完整口径说明')).toHaveTextContent('最近 7 天')
    expect(screen.getByTitle('footer 说明')).toHaveTextContent('全部请求成功率')
    expect(screen.getByText('≥ 99%')).toBeInTheDocument()
    expect(screen.getByText('正常')).toBeInTheDocument()
    expect(screen.getByText('无数据')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '服务可用性柱状趋势' })).toBeInTheDocument()
    expect(domain).toHaveBeenCalledWith([98.8])
  })

  it('uses shared semantic tokens for the threshold legend', () => {
    render(
      <ThresholdBarChart
        title="服务可用性"
        data={[
          {
            key: 'a',
            axisLabel: '12/19',
            tooltipLabel: '12/19 00:00',
            value: 100,
            tone: 'success',
          },
        ]}
        emptyLabel="暂无数据"
        ariaLabel="服务可用性柱状趋势"
        legend={[
          { tone: 'success', label: '正常' },
          { tone: 'warning', label: '关注' },
          { tone: 'danger', label: '异常' },
          { tone: 'empty', label: '无数据' },
        ]}
      />,
    )

    expect(screen.getByText('正常').previousElementSibling).toHaveStyle({
      backgroundColor: 'var(--success)',
    })
    expect(screen.getByText('关注').previousElementSibling).toHaveStyle({
      backgroundColor: 'var(--warning)',
    })
    expect(screen.getByText('异常').previousElementSibling).toHaveStyle({
      backgroundColor: 'var(--danger)',
    })
    expect(screen.getByText('无数据').previousElementSibling).toHaveStyle({
      backgroundColor: 'var(--cf-line-overlay-strong)',
    })
  })
})
