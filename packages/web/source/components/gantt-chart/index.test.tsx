import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { GanttChart, type GanttChartGroup } from './index.js'

const range = {
  start: new Date(2026, 11, 1),
  end: new Date(2026, 11, 10),
}

function makeGroups(): GanttChartGroup[] {
  return [
    {
      id: 'home',
      title: '首页横幅',
      items: [
        {
          id: 'a',
          title: '双十二活动',
          start: new Date(2026, 11, 2),
          end: new Date(2026, 11, 4),
          tone: 'warning',
        },
      ],
    },
    {
      id: 'signin',
      title: '登录页公告',
      items: [
        {
          id: 'b',
          title: '系统维护',
          start: new Date(2026, 11, 3),
          end: new Date(2026, 11, 5),
        },
      ],
    },
  ]
}

describe('GanttChart', () => {
  it('按分组渲染标题与条目，并展示月份表头', () => {
    render(<GanttChart groups={makeGroups()} range={range} now={new Date(2026, 11, 3)} />)

    expect(screen.getByText('首页横幅')).toBeInTheDocument()
    expect(screen.getByText('登录页公告')).toBeInTheDocument()
    // 标题在左侧行标题和条形里各出现一次
    expect(screen.getAllByText('双十二活动').length).toBe(2)
    expect(screen.getAllByText('2026/12').length).toBeGreaterThan(0)
  })

  it('点击条形触发回调并回传所属分组', () => {
    const onItemClick = vi.fn()
    render(
      <GanttChart
        groups={makeGroups()}
        range={range}
        now={new Date(2026, 11, 3)}
        onItemClick={onItemClick}
      />,
    )

    const bars = screen.getAllByRole('button', { name: '双十二活动' })
    fireEvent.click(bars[bars.length - 1])

    expect(onItemClick).toHaveBeenCalledTimes(1)
    expect(onItemClick.mock.calls[0]?.[0]).toMatchObject({ id: 'a' })
    expect(onItemClick.mock.calls[0]?.[1]).toMatchObject({ id: 'home' })
  })

  it('展示「今天」标记', () => {
    render(<GanttChart groups={makeGroups()} range={range} now={new Date(2026, 11, 3)} />)
    expect(screen.getByText('今天')).toBeInTheDocument()
  })

  it('将页脚固定在滚动区域之外', () => {
    const { container } = render(
      <GanttChart
        groups={makeGroups()}
        range={range}
        now={new Date(2026, 11, 3)}
        footer={<div>共 2 条</div>}
      />,
    )

    const footer = screen.getByText('共 2 条')
    expect(container.querySelector('[data-slot="gantt-footer"]')).toContainElement(footer)
    expect(container.querySelector('[data-slot="gantt-scroll"]')).not.toContainElement(footer)
  })

  it('数据为空时展示占位文案', () => {
    render(<GanttChart groups={[]} range={range} />)
    expect(screen.getByText('当前范围内没有可展示的安排')).toBeInTheDocument()
  })

  it('跨范围的任务被裁剪到时间轴边界', () => {
    const groups: GanttChartGroup[] = [
      {
        id: 'g',
        title: '分组',
        items: [
          {
            id: 'long',
            title: '长期公告',
            start: new Date(2026, 10, 20),
            end: new Date(2026, 11, 30),
          },
        ],
      },
    ]
    const { container } = render(
      <GanttChart groups={groups} range={range} now={new Date(2026, 11, 3)} dayWidth={40} />,
    )

    const bar = container.querySelector<HTMLButtonElement>('button[title="长期公告"]')
    expect(bar).not.toBeNull()
    // 10 天 * 40px，整段铺满
    expect(bar?.style.width).toBe('400px')
    expect(bar?.style.left).toBe('0px')
  })

  it('固定列表头与内容行等高拉伸，横向滚动时保持吸附', () => {
    const { container } = render(
      <GanttChart groups={makeGroups()} range={range} labelWidth={180} now={new Date(2026, 11, 3)} />,
    )

    const header = container.querySelector('[data-slot="surface-card-header"]')
    // 表头基础样式带 items-center，必须覆盖成 items-stretch，左侧固定块才会与日期表头等高
    expect(header?.className).toContain('items-stretch')

    const headerLabel = header?.querySelector<HTMLElement>('[role="columnheader"]')
    expect(headerLabel?.className).toContain('sticky')
    expect(headerLabel?.className).toContain('left-0')
    expect(headerLabel?.style.width).toBe('180px')

    const rowHeaders = container.querySelectorAll<HTMLElement>('[role="rowheader"]')
    expect(rowHeaders.length).toBeGreaterThan(0)
    for (const rowHeader of Array.from(rowHeaders)) {
      expect(rowHeader.className).toContain('sticky')
      expect(rowHeader.className).toContain('left-0')
      expect(rowHeader.style.width).toBe('180px')
    }
  })

  it('条形文案吸附到固定列右侧，横向滚动时保持可见', () => {
    const { container } = render(
      <GanttChart groups={makeGroups()} range={range} labelWidth={200} now={new Date(2026, 11, 3)} />,
    )

    const bar = container.querySelector<HTMLButtonElement>('button[title="双十二活动"]')
    expect(bar).not.toBeNull()
    // 不裁剪溢出，标签才能随横向滚动吸附
    expect(bar?.className).toContain('overflow-visible')
    const label = bar?.querySelector<HTMLElement>('.sticky')
    expect(label).not.toBeNull()
    expect(label?.style.left).toBe('200px')
  })
})
