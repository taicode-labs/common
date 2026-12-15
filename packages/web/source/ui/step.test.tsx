import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Step } from './step.js'

const steps = [
  { key: 'gateway', label: '选择网关' },
  { key: 'dataset', label: '选择数据' },
  { key: 'execution', label: '执行设置' },
] as const

describe('Step', () => {
  it('marks the current step and keeps completed steps selectable', () => {
    const onSelect = vi.fn()

    render(
      <Step
        aria-label="测试任务配置"
        steps={steps}
        current={1}
        completed={[0]}
        onSelect={onSelect}
      />,
    )

    expect(screen.getByText('选择数据').closest('[aria-current="step"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '选择网关' }))
    expect(onSelect).toHaveBeenCalledWith(0)
  })

  it('renders as a read-only sequence when onSelect is omitted', () => {
    render(<Step aria-label="当前进度" steps={steps} current={0} />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('选择网关').closest('[aria-current="step"]')).not.toBeNull()
  })
})
