import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { GaugeIcon } from 'lucide-react'
import { describe, expect, it } from 'vitest'

import { MetricBand } from './index.js'

describe('MetricBand', () => {
  it('renders independent metric surfaces with detail rows', () => {
    const { container } = render(
      <MetricBand
        items={[
          {
            key: 'latency',
            label: '延迟损失',
            value: '+84.2 ms',
            tone: 'success',
            accent: 'var(--chart-cat-2)',
            icon: GaugeIcon,
            details: [
              { label: 'P50', value: '+82.4 ms' },
              { label: 'P95', value: '+88.8 ms' },
              { label: 'P99', value: '+90.1 ms' },
            ],
          },
        ]}
      />,
    )

    expect(screen.getByText('延迟损失')).toBeInTheDocument()
    expect(screen.getByText('+84.2 ms')).toHaveClass('text-success')
    expect(screen.getByText('P50')).toBeInTheDocument()
    expect(container.querySelector('dl')).toHaveClass(
      'grid-cols-[minmax(60px,0.72fr)_minmax(136px,1.45fr)_minmax(72px,0.8fr)]',
    )
  })

  it('adapts the band and detail grids to the number of items', () => {
    const { container } = render(
      <MetricBand
        items={[
          {
            key: 'one',
            label: '项目一',
            value: '1',
            details: [{ label: 'A', value: '1' }, { label: 'B', value: '2' }],
          },
          {
            key: 'two',
            label: '项目二',
            value: '2',
          },
        ]}
      />,
    )

    const band = container.querySelector('.grid.gap-3')
    expect(band).toHaveClass('@2xl:grid-cols-2')
    expect(container.querySelector('dl')).toHaveClass('grid-cols-2')
  })

  it('uses explicit titles without duplicating sanitized values', () => {
    render(
      <MetricBand
        items={[
          {
            key: 'availability',
            label: '目标网关可用性',
            value: <strong>99.2%</strong>,
            title: '目标网关可用性 99.2%',
            details: [{ label: '成功', value: 120, title: '成功 120' }],
          },
        ]}
      />,
    )

    expect(screen.getByTitle('目标网关可用性 99.2%')).toBeInTheDocument()
    expect(screen.getAllByTitle('成功 120')).toHaveLength(2)
  })
})
