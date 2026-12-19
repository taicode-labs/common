import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DescriptionList } from './index.js'

describe('DescriptionList', () => {
  it('renders semantic field blocks in a responsive two-column layout', () => {
    const { container } = render(
      <DescriptionList
        aria-label="任务配置"
        items={[
          { key: 'gateway', label: '被测网关', value: 'OSW 本地代理' },
          { key: 'endpoint', label: '网关地址', value: 'http://127.0.0.1:9300', mono: true },
        ]}
      />,
    )

    expect(container.querySelector('[data-slot="description-list"]')).toHaveClass('@container')
    expect(container.querySelector('[data-slot="description-list"]')).toHaveAttribute(
      'data-variant',
      'pockets',
    )
    expect(container.querySelector('dl')).toHaveClass('grid-cols-1', '@md:grid-cols-2', 'gap-1.5')
    expect(container.querySelectorAll('[data-slot="description-list-item"]')).toHaveLength(2)
    expect(screen.getByText('被测网关').tagName).toBe('DT')
    expect(screen.getByText('OSW 本地代理').tagName).toBe('DD')
    expect(screen.getByText('http://127.0.0.1:9300')).toHaveClass('font-mono', 'tabular-nums')
  })

  it('supports explicit columns, spans and item classes', () => {
    const { container } = render(
      <DescriptionList
        columns={3}
        itemClassName="shared-item"
        items={[
          { key: 'one', label: 'A', value: '1' },
          { key: 'two', label: 'B', value: '2', span: 2, className: 'wide-item' },
          { key: 'full', label: 'C', value: '3', span: 'full' },
        ]}
      />,
    )

    expect(container.querySelector('dl')).toHaveClass('grid-cols-1', '@2xl:grid-cols-3')
    const items = container.querySelectorAll('[data-slot="description-list-item"]')
    expect(items[0]).toHaveClass('shared-item')
    expect(items[1]).toHaveClass('shared-item', 'wide-item', '@2xl:col-span-2')
    expect(items[2]).toHaveClass('col-span-full')
    expect(items[0]).not.toHaveClass('@2xl:col-span-2')
  })

  it('uses one- and two-column layouts with container-aware spans', () => {
    const { container } = render(
      <DescriptionList
        columns={2}
        items={[
          { key: 'single', label: '单列', value: '值' },
          { key: 'wide', label: '跨列', value: '值', span: 2 },
        ]}
      />,
    )

    expect(container.querySelector('dl')).toHaveClass('@md:grid-cols-2')
    const items = container.querySelectorAll('[data-slot="description-list-item"]')
    expect(items[0]).not.toHaveClass('@md:col-span-2')
    expect(items[1]).toHaveClass('@md:col-span-2')
  })

  it('sets explicit tooltips on both the term and definition', () => {
    render(
      <DescriptionList
        items={[
          {
            key: 'endpoint',
            label: '网关地址',
            value: <strong>https://gateway.example.com</strong>,
            title: '网关地址 https://gateway.example.com',
          },
        ]}
      />,
    )

    expect(screen.getAllByTitle('网关地址 https://gateway.example.com')).toHaveLength(2)
  })

  it('renders the compact board variant as one connected grid', () => {
    const { container } = render(
      <DescriptionList
        variant="board"
        items={[
          { key: 'gateway', label: '被测网关', value: 'OSW 本地代理' },
          { key: 'endpoint', label: '网关地址', value: 'http://127.0.0.1:9300', mono: true },
        ]}
      />,
    )

    expect(container.querySelector('[data-slot="description-list"]')).toHaveAttribute(
      'data-variant',
      'board',
    )
    expect(container.querySelector('dl')).toHaveClass(
      'gap-px',
      'rounded-(--radius-ui-md)',
      'border-(--cf-line)',
      'bg-(--cf-line)',
    )
    expect(container.querySelector('[data-slot="description-list-item"]')).toHaveClass(
      'bg-card',
      'px-3',
      'py-2.5',
    )
  })

  it('defaults label strips to one column and supports explicit multi-column strips', () => {
    const items = [
      { key: 'gateway', label: '被测网关', value: 'OSW 本地代理' },
      { key: 'endpoint', label: '网关地址', value: 'http://127.0.0.1:9300', mono: true },
    ]
    const { container, rerender } = render(
      <DescriptionList variant="label-strips" items={items} />,
    )

    expect(container.querySelector('dl')).toHaveClass('grid-cols-1')
    expect(container.querySelector('dl')).not.toHaveClass('@md:grid-cols-2')
    expect(container.querySelector('[data-slot="description-list-item"]')).toHaveClass(
      'grid-cols-[104px_minmax(0,1fr)]',
      'gap-3',
      'bg-(--cf-surface-recessed)',
    )

    rerender(<DescriptionList variant="label-strips" columns={2} items={items} />)
    expect(container.querySelector('dl')).toHaveClass('@md:grid-cols-2')
  })

  it('renders value-first fields with the definition above the label visually', () => {
    const { container } = render(
      <DescriptionList
        variant="value-first"
        items={[
          { key: 'gateway', label: '被测网关', value: 'OSW 本地代理' },
          { key: 'count', label: '请求总数', value: '20', mono: true },
        ]}
      />,
    )

    const items = container.querySelectorAll('[data-slot="description-list-item"]')
    expect(items[0]).toHaveClass('flex', 'flex-col', 'bg-(--cf-surface-recessed)')
    const definition = screen.getByText('20')
    expect(definition).toHaveClass('order-first', 'm-0', 'text-ui-sm', 'font-semibold', 'font-mono')
    expect(screen.getByText('请求总数')).toHaveClass('mt-1', 'font-medium')
  })
})
