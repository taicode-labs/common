import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { IdentityHeader } from './index.js'

describe('IdentityHeader', () => {
  it('renders entity identity, optional badge and metadata', () => {
    const { container } = render(
      <IdentityHeader
        visual="A"
        title="admin"
        badge={{ label: '正常', variant: 'success', dot: true }}
        secondary={<button type="button">复制 ID</button>}
        items={[
          { key: 'online', label: '最近在线', value: '2026/12/24 21:49:18' },
          { key: 'created', label: '创建于', value: '2026/12/24' },
          { key: 'ip', label: '登录 IP', value: '127.0.0.1', valueClassName: 'font-mono' },
          { key: 'client', label: '登录环境', value: 'Windows · Chrome 159' },
        ]}
      />,
    )

    expect(screen.getByRole('heading', { name: 'admin' })).toHaveClass('truncate')
    expect(screen.getByText('正常').closest('[data-slot="badge"]')).toHaveClass('px-2')
    expect(screen.getByRole('button', { name: '复制 ID' })).toBeInTheDocument()
    expect(screen.getByText('127.0.0.1')).toHaveClass('font-mono')

    const header = container.querySelector('[data-slot="identity-header"]')
    const details = container.querySelector('[data-slot="identity-header-details"]')
    expect(header).toHaveClass('@container', 'border-b')
    expect(details).toHaveClass('grid-cols-2', '@4xl:flex')
  })

  it('spans the final odd item on narrow containers and collapses padding on desktop', () => {
    const { container } = render(
      <IdentityHeader
        visual="O"
        title="Workspace"
        items={[
          { label: '创建于', value: '2026/12/24' },
          { label: '下级团队', value: '3' },
          { label: '成员', value: '8' },
        ]}
      />,
    )

    const items = container.querySelectorAll('[data-slot="identity-header-detail"]')
    expect(items[0]).toHaveClass('pl-0', 'pr-3', '@4xl:pl-0', '@4xl:pr-4')
    expect(items[1]).toHaveClass('pl-3', 'pr-0', '@4xl:px-4')
    expect(items[2]).toHaveClass(
      'col-span-2',
      '@4xl:col-span-1',
      '@4xl:pl-4',
      '@4xl:pr-0',
    )
  })

  it('uses a single column for one item and skips metadata when none are given', () => {
    const { container, rerender } = render(
      <IdentityHeader
        visual="A"
        title="Account"
        items={[{ label: '创建于', value: '2026/12/24' }]}
      />,
    )

    expect(container.querySelector('[data-slot="identity-header-details"]')).toHaveClass('grid-cols-1')

    rerender(<IdentityHeader visual="A" title="Account" />)
    expect(container.querySelector('[data-slot="identity-header-details"]')).not.toBeInTheDocument()
    expect(container.querySelector('[data-slot="identity-header-secondary"]')).not.toBeInTheDocument()
  })
})
