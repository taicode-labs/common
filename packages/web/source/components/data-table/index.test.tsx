import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import { DataTable, type DataTableColumn } from './data-table.js'

interface Row {
  readonly id: string
  readonly name: string
}

const columns: readonly DataTableColumn<Row>[] = [
  {
    key: 'name',
    header: 'Name',
    cell: row => row.name,
    minWidth: 220,
  },
  {
    key: 'actions',
    header: 'Actions',
    align: 'right',
    canHide: false,
    draggable: false,
    minWidth: 280,
    cell: () => <button type="button">More actions</button>,
  },
]

const rows: readonly Row[] = [{ id: 'user-1', name: 'yinxulai' }]
const originalInnerWidth = window.innerWidth

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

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
  setViewportWidth(originalInnerWidth)
})

describe('DataTable responsive action column', () => {
  it('移动端忽略桌面操作列宽度，并把表头文案保留给辅助技术', () => {
    setViewportWidth(390)
    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={row => row.id}
        storageKey="test.responsive-actions.mobile"
      />,
    )

    const actionsHeader = screen.getByRole('columnheader', { name: 'Actions' })
    expect(actionsHeader).toHaveStyle({ minWidth: '48px' })
    expect(actionsHeader).toHaveClass('sticky', 'right-0')
    expect(screen.getByText('Actions')).toHaveClass('sr-only')
  })

  it('桌面端继续使用业务声明的操作列宽度', () => {
    setViewportWidth(1024)
    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={row => row.id}
        storageKey="test.responsive-actions.desktop"
      />,
    )

    const actionsHeader = screen.getByRole('columnheader', { name: 'Actions' })
    expect(actionsHeader).toHaveStyle({ minWidth: '280px' })
    expect(screen.getByText('Actions')).not.toHaveClass('sr-only')
  })
})
