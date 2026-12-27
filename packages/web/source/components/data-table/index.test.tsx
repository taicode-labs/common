import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { DataTable, type DataTableColumn } from './data-table.js'
import { EmptyView } from '../empty-view.js'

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

describe('DataTable header drag handle', () => {
  const numericColumns: readonly DataTableColumn<Row>[] = [
    {
      key: 'latency',
      header: '延时',
      align: 'right',
      sortValue: row => row.name,
      cell: row => row.name,
    },
  ]

  it('拖拽手柄脱离文档流，右对齐表头不再被占位挤压', () => {
    const { container } = render(
      <DataTable
        columns={numericColumns}
        rows={rows}
        rowKey={row => row.id}
        storageKey="test.drag-handle.align-right"
      />,
    )

    const handle = container.querySelector('.lucide-grip-vertical')
    expect(handle).not.toBeNull()
    expect(handle).toHaveClass('absolute', 'pointer-events-none', 'left-0.5')
    expect(handle).not.toHaveClass('shrink-0')
  })

  it('列设置内可以直接拖动调整列顺序', async () => {
    const reorderColumns: readonly DataTableColumn<Row>[] = [
      { key: 'name', header: 'Name', cell: row => row.name },
      { key: 'id', header: 'ID', cell: row => row.id },
      { key: 'actions', header: 'Actions', cell: () => 'Open' },
    ]
    render(
      <DataTable
        columns={reorderColumns}
        rows={rows}
        rowKey={row => row.id}
        storageKey="test.column-settings.reorder"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '列设置' }))
    const settingRows = await waitFor(() => {
      const rowsInSettings = document.querySelectorAll('[data-slot="column-setting-row"]')
      expect(rowsInSettings).toHaveLength(3)
      return [...rowsInSettings]
    })
    const dataTransfer = {
      effectAllowed: 'move',
      dropEffect: 'move',
      setData: vi.fn(),
      getData: vi.fn(() => 'name'),
    }

    fireEvent.dragStart(settingRows[0], { dataTransfer })
    fireEvent.dragOver(settingRows[1], { dataTransfer, clientY: 100 })
    fireEvent.drop(settingRows[1], { dataTransfer })

    await waitFor(() => {
      expect([...document.querySelectorAll('thead th')].map(header => header.textContent?.trim()))
        .toEqual(['ID', 'Name', 'Actions'])
    })
  })

  it('筛选项紧跟排序内容，不再被 flex-1 推到表头另一端', () => {
    const { container } = render(
      <DataTable
        columns={[{
          key: 'name',
          header: 'Name',
          sortValue: row => row.name,
          filterValue: row => row.name,
          cell: row => row.name,
        }]}
        rows={rows}
        rowKey={row => row.id}
        storageKey="test.header.filter-alignment"
      />,
    )

    const headerContent = container.querySelector('[data-slot="column-header-content"]')
    const filter = screen.getByRole('button', { name: '筛选' })
    expect(headerContent).not.toHaveClass('flex-1')
    expect(headerContent?.nextElementSibling).toBe(filter)
  })
})

interface SelectionRow {
  readonly id: string
  readonly name: string
}

const selectionRows: readonly SelectionRow[] = [
  { id: 'alpha', name: 'alpha' },
  { id: 'beta', name: 'beta' },
  { id: 'gamma', name: 'gamma' },
]

const selectionColumns: readonly DataTableColumn<SelectionRow>[] = [
  {
    key: 'name',
    header: 'Name',
    cell: row => row.name,
    filterValue: row => row.name,
  },
]

interface SelectionHarnessProps {
  readonly isRowSelectable?: (row: SelectionRow) => boolean
  readonly disabled?: boolean
}

function SelectionHarness(props: SelectionHarnessProps) {
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string>>(() => new Set())
  return (
    <DataTable
      columns={selectionColumns}
      rows={selectionRows}
      rowKey={row => row.id}
      storageKey="test.selection"
      selection={{
        selectedKeys,
        onSelectedKeysChange: setSelectedKeys,
        selectRowLabel: row => `选择 ${row.name}`,
        isRowSelectable: props.isRowSelectable,
        disabled: props.disabled,
      }}
    />
  )
}

describe('DataTable selection', () => {
  it('表头全选只作用于当前可见行，筛选外的行保持未选', () => {
    render(<SelectionHarness />)

    fireEvent.change(screen.getByPlaceholderText('搜索当前列表'), { target: { value: 'alpha' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '全选' }))

    expect(screen.getByRole('checkbox', { name: '选择 alpha' })).toBeChecked()

    fireEvent.change(screen.getByPlaceholderText('搜索当前列表'), { target: { value: '' } })

    expect(screen.getByRole('checkbox', { name: '选择 alpha' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '选择 beta' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: '选择 gamma' })).not.toBeChecked()
  })

  it('部分选中时表头全选显示混合状态', () => {
    render(<SelectionHarness />)

    fireEvent.click(screen.getByRole('checkbox', { name: '选择 alpha' }))

    expect(screen.getByRole('checkbox', { name: '全选' })).toHaveAttribute('aria-checked', 'mixed')
  })

  it('不可选行不参与全选且保持禁用', () => {
    render(<SelectionHarness isRowSelectable={row => row.id !== 'beta'} />)

    fireEvent.click(screen.getByRole('checkbox', { name: '全选' }))

    expect(screen.getByRole('checkbox', { name: '选择 alpha' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '选择 gamma' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '选择 beta' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: '选择 beta' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: '全选' })).toBeChecked()
  })
})

describe('DataTable custom rows', () => {
  it('允许业务接管行容器，并在同一表格内追加受控行', () => {
    function CustomRow(props: {
      readonly row: Row
      readonly renderCell: (column: DataTableColumn<Row>) => ReactNode
      readonly selectionCell: ReactNode
      readonly className: string
    }) {
      return (
        <tr className={props.className} data-testid={`row-${props.row.id}`}>
          {props.selectionCell}
          {columns.map(props.renderCell)}
        </tr>
      )
    }

    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={row => row.id}
        storageKey="test.custom-rows"
        rowComponent={CustomRow}
        extraRows={<tr data-testid="controlled-row"><td colSpan={2}>Inline editor</td></tr>}
      />,
    )

    expect(screen.getByTestId('row-user-1')).toBeInTheDocument()
    expect(screen.getByTestId('controlled-row')).toBeInTheDocument()
  })
})

describe('DataTable empty state', () => {
  it('在表格表面内使用 inline 占位承接 EmptyView，不生成第二层卡片', () => {
    const { container } = render(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={row => row.id}
        storageKey="test.empty-state"
        empty={<EmptyView title="暂无记录" description="创建一条记录后会出现在这里。" />}
      />,
    )

    const placeholder = container.querySelector<HTMLElement>('[data-slot="empty-placeholder"]')
    const view = container.querySelector<HTMLElement>('[data-slot="empty-view"]')
    expect(placeholder).toHaveAttribute('data-variant', 'inline')
    expect(placeholder).not.toHaveClass('surface-card')
    expect(placeholder).toContainElement(view)
    expect(screen.getByText('暂无记录')).toBeInTheDocument()
  })
})
