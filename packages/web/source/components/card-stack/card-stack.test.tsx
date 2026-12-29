import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { CardStack } from './index.js'

describe('CardStack', () => {
  it('单卡模式下只渲染当前卡与内容区', () => {
    const { container } = render(
      <CardStack data-motion="none">
        <CardStack.Current>
          <CardStack.Body>当前内容</CardStack.Body>
        </CardStack.Current>
      </CardStack>,
    )

    expect(container.querySelector('[data-slot="card-stack"]')).toBeInTheDocument()
    expect(container.querySelector('[data-slot="card-stack-previous"]')).not.toBeInTheDocument()
    expect(container.querySelector('[data-slot="card-stack-next"]')).not.toBeInTheDocument()
    expect(screen.getByText('当前内容')).toHaveAttribute('data-slot', 'card-stack-body')
  })

  it('按 E10 顺序组合上一张、当前卡、底部操作和下一张', () => {
    const { container } = render(
      <CardStack data-direction="backward" data-motion="none">
        <CardStack.Previous>已完成 3 步</CardStack.Previous>
        <CardStack.Current>
          <CardStack.Body>对象存储</CardStack.Body>
          <CardStack.Footer>
            <button type="button">下一步</button>
          </CardStack.Footer>
        </CardStack.Current>
        <CardStack.Next>后面还有 4 个步骤</CardStack.Next>
      </CardStack>,
    )

    const stack = container.querySelector('[data-slot="card-stack"]')
    expect([...stack?.children ?? []].map(node => node.getAttribute('data-slot'))).toEqual([
      'card-stack-previous',
      'card-stack-current',
      'card-stack-next',
    ])
    expect(screen.getByText('下一步').closest('footer')).toHaveAttribute('data-slot', 'card-stack-footer')
    expect(screen.getByText('对象存储')).toHaveAttribute('data-slot', 'card-stack-body')
  })

  it('摘要槽通过 asChild 组合为真实按钮并透传事件与属性', () => {
    const onClick = vi.fn()
    render(
      <CardStack>
        <CardStack.Previous asChild>
          <button type="button" onClick={onClick}>
            返回上一步
          </button>
        </CardStack.Previous>
        <CardStack.Current data-direction="backward">
          <CardStack.Body>内容</CardStack.Body>
        </CardStack.Current>
      </CardStack>,
    )

    const previous = screen.getByRole('button', { name: '返回上一步' })
    fireEvent.click(previous)

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(previous).toHaveAttribute('data-slot', 'card-stack-previous')
    expect(screen.getByText('内容').parentElement).toHaveAttribute('data-direction', 'backward')
  })

  it('支持在根节点关闭动画并保留自定义类名', () => {
    const { container } = render(
      <CardStack className="custom-stack" data-direction="backward" data-motion="none">
        <CardStack.Current className="custom-current">
          <CardStack.Body>内容</CardStack.Body>
        </CardStack.Current>
      </CardStack>,
    )

    expect(container.querySelector('[data-slot="card-stack"]')).toHaveClass('custom-stack')
    expect(container.querySelector('[data-slot="card-stack"]')).toHaveAttribute('data-motion', 'none')
    expect(container.querySelector('[data-slot="card-stack-current"]')).toHaveClass('custom-current')
  })
})
