import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EntityHeader } from './index.js'

describe('EntityHeader', () => {
  it('renders a compact single-line identity row with icon badge and metadata', () => {
    const { container } = render(
      <EntityHeader
        visual="A"
        title="admin"
        badge={{
          label: '正常',
          variant: 'success',
          icon: <svg data-testid="status-icon" />,
        }}
        secondary={<button type="button">复制 ID</button>}
        items={[
          { key: 'online', label: '最近在线', value: '2026/12/27 10:58:08' },
          { key: 'created', label: '创建于', value: '2026/12/24' },
          { key: 'ip', label: '登录 IP', value: '127.0.0.1', valueClassName: 'font-mono' },
          { key: 'client', label: '登录环境', value: 'Windows · Chrome 159' },
        ]}
      />,
    )

    const heading = screen.getByRole('heading', { name: 'admin' })
    expect(heading).toHaveClass('min-w-0', 'shrink', 'truncate', 'text-ui-md')
    expect(heading).toHaveAttribute('title', 'admin')
    expect(screen.getByTestId('status-icon').closest('[data-slot="badge"]')).toHaveClass('shrink-0')
    expect(screen.getByRole('button', { name: '复制 ID' })).toBeInTheDocument()

    const ip = screen.getByText('127.0.0.1')
    expect(ip).toHaveClass('text-ui-xs', 'font-medium', 'font-mono')
    expect(ip).toHaveAttribute('title', '127.0.0.1')

    const header = container.querySelector('[data-slot="entity-header"]')
    const details = container.querySelector('[data-slot="entity-header-details"]')
    expect(header).toHaveClass('surface-card', 'overflow-hidden', '@container')
    expect(header).not.toHaveClass('border-b')
    expect(details).toHaveClass('grid-cols-2', '@4xl:grid-cols-4', 'border-t')
  })

  it('keeps metadata aligned for one, two and three fields', () => {
    const { container, rerender } = render(
      <EntityHeader
        visual="A"
        title="Account"
        items={[{ label: '创建于', value: '2026/12/24' }]}
      />,
    )

    expect(container.querySelector('[data-slot="entity-header-details"]')).toHaveClass('grid-cols-1')

    rerender(
      <EntityHeader
        visual="A"
        title="Account"
        items={[
          { label: '创建于', value: '2026/12/24' },
          { label: '状态', value: '正常' },
        ]}
      />,
    )
    expect(container.querySelector('[data-slot="entity-header-details"]')).toHaveClass('grid-cols-2')

    rerender(
      <EntityHeader
        visual="A"
        title="Account"
        items={[
          { label: '创建于', value: '2026/12/24' },
          { label: '团队', value: '3' },
          { label: '成员', value: '8' },
        ]}
      />,
    )
    const details = container.querySelector('[data-slot="entity-header-details"]')
    const items = container.querySelectorAll('[data-slot="entity-header-detail"]')
    expect(details).toHaveClass('grid-cols-2', '@4xl:grid-cols-3')
    expect(items[2]).toHaveClass('col-span-2', '@4xl:col-span-1')
  })

  it('uses explicit metadata titles and skips optional regions when absent', () => {
    const { container, rerender } = render(
      <EntityHeader
        visual="A"
        title={<span>Account</span>}
        items={[{
          label: '登录环境',
          value: 'Windows · Chrome 159',
          title: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        }]}
      />,
    )

    expect(screen.getByText('Windows · Chrome 159')).toHaveAttribute(
      'title',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    )

    rerender(<EntityHeader visual="A" title="Account" />)
    expect(container.querySelector('[data-slot="entity-header-details"]')).not.toBeInTheDocument()
    expect(container.querySelector('[data-slot="entity-header-secondary"]')).not.toBeInTheDocument()
  })
})
