import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import Fuse from 'fuse.js'
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  FilterIcon,
  GripVerticalIcon,
  RotateCcwIcon,
  Columns3Icon,
  SearchIcon,
  XIcon,
} from 'lucide-react'

import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Input } from '../../ui/input.js'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js'
import { SurfaceCardBody, SurfaceCardHeader, SurfaceCardShell } from '../surface-card/index.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useIsMobile } from '../../hooks/use-mobile/index.js'

const messages = {
  'zh-CN': {
    columns: '列设置',
    reset: '重置',
    search: '搜索当前列表',
    filter: '筛选',
    filter_placeholder: '包含…',
    clear_filter: '清除筛选',
    clear_all_filters: '清除全部筛选',
    filtered_summary: '本页筛选',
    sort_asc: '升序排列',
    sort_desc: '降序排列',
    no_result: '没有符合筛选条件的数据',
    summary_total: '共 {total} 条',
    summary_visible: '共 {total} 条，当前显示 {visible} 条',
    select_all: '全选',
    select_row: '选择此行',
  },
  'en-US': {
    columns: 'Columns',
    reset: 'Reset',
    search: 'Search this list',
    filter: 'Filter',
    filter_placeholder: 'Contains…',
    clear_filter: 'Clear filter',
    clear_all_filters: 'Clear all filters',
    filtered_summary: 'Filtered on this page',
    sort_asc: 'Sort ascending',
    sort_desc: 'Sort descending',
    no_result: 'No rows match the current filters',
    summary_total: '{total} total',
    summary_visible: '{total} total, showing {visible}',
    select_all: 'Select all',
    select_row: 'Select row',
  },
}

import type { ComponentType, ReactNode } from 'react'

export type DataTableSortOrder = 'asc' | 'desc'

export interface DataTableSort {
  readonly key: string
  readonly order: DataTableSortOrder
}

/**
 * 表格行选择。
 *
 * 只管理选中状态；批量操作仍由业务放在工具栏，通过 `selectedKeys` 读取选中行。
 * 选择键与 `rowKey` 保持一致，表头全选只作用于当前可见（含筛选）的可选行。
 */
export interface DataTableSelection<T> {
  readonly selectedKeys: ReadonlySet<string>
  readonly onSelectedKeysChange: (keys: ReadonlySet<string>) => void
  /** 表头全选的无障碍名称，默认「全选」 */
  readonly selectAllLabel?: string
  /** 行复选框的无障碍名称，默认「选择此行」 */
  readonly selectRowLabel?: (row: T) => string
  /** 整体禁用选择（例如只读模式） */
  readonly disabled?: boolean
  /** 单行是否可选；返回 false 的行不渲染可选状态，也不参与全选 */
  readonly isRowSelectable?: (row: T) => boolean
}

/**
 * 一列的定义。
 *
 * `sortValue` / `filterValue` 决定这一列能否排序 / 参与筛选：
 * 没有提供对应取值函数的列仍然可以展示，但不会出现在排序与筛选中。
 */
export interface DataTableColumn<T> {
  /** 列唯一键，也是持久化顺序与显隐的标识 */
  readonly key: string
  /**
   * 服务端排序字段。
   *
   * 列 key 负责界面顺序与显隐，排序字段可能和它不同（例如「事件类型」列按 classId 排）。
   * 缺省时直接用列 key。
   */
  readonly sortKey?: string
  readonly header: ReactNode
  readonly cell: (row: T) => ReactNode
  /** 排序取值；返回 undefined 的行排在最后 */
  readonly sortValue?: (row: T) => string | number | null | undefined
  /** 筛选/搜索取值；缺省表示该列不参与筛选 */
  readonly filterValue?: (row: T) => string | number | null | undefined
  /** 全局搜索里的字段权重，默认 1；名称类字段可以给更高权重 */
  readonly filterWeight?: number
  /** 文本对齐，默认左对齐 */
  readonly align?: 'left' | 'right'
  /** 额外单元格 className */
  readonly className?: string
  readonly headerClassName?: string
  /** 初始不展示（仍可在列设置里打开） */
  readonly defaultHidden?: boolean
  /** 是否允许在列设置里隐藏；操作列通常是 false */
  readonly canHide?: boolean
  /** 是否允许拖动排序；操作列通常是 false */
  readonly draggable?: boolean
  /** 窄屏横向滚动时固定在右侧；动作列默认启用 */
  readonly pinRight?: boolean
  /** 固定最小宽度，避免窄屏被压扁 */
  readonly minWidth?: number
}

const MOBILE_ACTION_COLUMN_MIN_WIDTH = 48

function isImplicitActionsColumn<T>(column: DataTableColumn<T>): boolean {
  return column.key === 'actions'
    && column.align === 'right'
    && column.canHide === false
}

function isPinnedRightColumn<T>(column: DataTableColumn<T>): boolean {
  return column.pinRight ?? isImplicitActionsColumn(column)
}

export interface DataTableLabels {
  readonly columns: string
  readonly reset: string
  readonly search: string
  readonly filter: string
  readonly filterPlaceholder: string
  readonly clearFilter: string
  readonly clearAllFilters: string
  /** 筛选生效时的本页结果提示；服务端分页总数不会因本页筛选而改变 */
  readonly filteredSummary?: (visible: number, total: number) => string
  readonly sortAsc: string
  readonly sortDesc: string
  readonly noResult: string
}

export interface DataTableProps<T> {
  /**
   * 卡片标题；表格自身就是一块表面，需要标题时直接传进来，
   * 不要在外面再套一层 `SurfaceCard` 造成两层 head。
   */
  readonly title?: ReactNode
  /** 口径说明，跟在标题后面，不单独占一行 */
  readonly description?: ReactNode
  readonly columns: readonly DataTableColumn<T>[]
  readonly rows: readonly T[]
  readonly rowKey: (row: T) => string
  /** localStorage 键；不同表必须唯一 */
  readonly storageKey: string
  /** 应用级命名空间前缀，例如 `account` / `notice` */
  readonly storageKeyPrefix?: string
  /** 文案覆盖；不传时使用组件自带语言包 */
  readonly labels?: Partial<DataTableLabels>
  readonly loading?: boolean
  readonly empty?: ReactNode
  /**
   * 表格级工具（批量操作、局部动作等）。
   *
   * 页面级的新建、刷新放到壳层的页面工具行，不要塞进表格标题条。
   */
  readonly toolbar?: ReactNode
  /** 表格底部的附加内容（分页等），与表格共用一个卡片 */
  readonly footer?: ReactNode
  /** 是否显示全局搜索框 */
  readonly searchable?: boolean
  /**
   * 筛选职责：
   * - `local`：表格自己处理搜索与列筛选（默认，适合纯前端小表）
   * - `external`：筛选与请求由页面 FilterBar 负责，表格只保留排序、列设置与拖拽
   */
  readonly filterMode?: 'local' | 'external'
  /**
   * 受控排序。
   *
   * 传入 `onSortChange` 后表头点击只上报排序意图，不再对当前页数据排序——
   * 服务端分页的列表必须由请求结果决定顺序，否则会出现“只排了本页”的错觉。
   */
  readonly sort?: DataTableSort | null
  readonly onSortChange?: (sort: DataTableSort | null) => void
  readonly skeletonRows?: number
  readonly className?: string
  /** 空状态已处在卡片内部时使用 compact，去掉 PageState 自带的卡片外观 */
  readonly emptyVariant?: 'default' | 'compact'
  /** 没有自定义 footer 时，是否自动渲染统一的条数统计 */
  readonly showSummary?: boolean
  /** 统计里的总数；默认取当前 rows 数量，外部已过滤时可用它保留全量总数 */
  readonly summaryTotal?: number
  /** 行选择；传入后表格内置首列复选框，选择状态由业务受控 */
  readonly selection?: DataTableSelection<T>
  /**
   * 自定义行组件。
   *
   * 适用于需要把行本身接入交互系统的场景（例如 dnd-kit 的排序队列）。
   * 组件仍使用 DataTable 生成的单元格、固定列样式与选择列，只接管 `<TableRow>` 的外层行为。
   */
  readonly rowComponent?: ComponentType<DataTableRowRenderProps<T>>
  /** 数据行之后追加的受控行，例如就地新增表单；仍位于同一个表格表面内。 */
  readonly extraRows?: ReactNode
}

export interface DataTableRowRenderProps<T> {
  readonly row: T
  readonly index: number
  readonly rowKey: string
  readonly columns: readonly DataTableColumn<T>[]
  /** 已按列对齐、固定列与 className 处理过的单元格。 */
  readonly renderCell: (column: DataTableColumn<T>) => ReactNode
  /** 已处理选择状态的单元格；没有选择配置时为 null。 */
  readonly selectionCell: ReactNode
  readonly className: string
}

export interface DataTableSummaryProps {
  readonly total: number
  /** 当前筛选后仍可见的条数；与 total 相同时只显示总数 */
  readonly visible?: number
  /** 右侧操作区，例如自定义按钮 */
  readonly actions?: ReactNode
  readonly className?: string
}

/**
 * 数据表统一页脚统计。
 *
 * 列表页没有分页时直接用它，避免每个页面各写一条 `border-t + 共 N 条`。
 */
export function DataTableSummary(props: DataTableSummaryProps) {
  const { total, visible, actions, className } = props
  const t = useTranslate(messages)
  const showVisible = visible !== undefined && visible !== total

  return (
    <div
      className={mergeClassNames(
        'flex min-h-10 items-center justify-between gap-3 border-t border-(--cf-line-overlay) px-4 py-2 text-ui-xs text-muted-foreground tabular-nums',
        className,
      )}
    >
      <span className="min-w-0 truncate">
        {showVisible
          ? t('summary_visible', { total, visible })
          : t('summary_total', { total })}
      </span>
      {actions !== undefined && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

interface TablePreference {
  order?: string[]
  hidden?: string[]
}

/** 列顺序 / 显隐是纯界面偏好，按表持久化；坏数据直接忽略 */
function readPreference(storageKey: string): TablePreference {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(`common-web.table.${storageKey}`)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return {}
    const value = parsed as TablePreference
    return {
      order: Array.isArray(value.order) ? value.order.filter(item => typeof item === 'string') : undefined,
      hidden: Array.isArray(value.hidden) ? value.hidden.filter(item => typeof item === 'string') : undefined,
    }
  } catch {
    return {}
  }
}

function writePreference(storageKey: string, value: TablePreference): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`common-web.table.${storageKey}`, JSON.stringify(value))
  } catch {
    // 隐私模式或配额满：偏好降级为本次会话内生效
  }
}

function defaultOrder<T>(columns: readonly DataTableColumn<T>[]): string[] {
  return columns.map(column => column.key)
}

function defaultHidden<T>(columns: readonly DataTableColumn<T>[]): string[] {
  return columns.filter(column => column.defaultHidden).map(column => column.key)
}

/**
 * 合并「用户保存的顺序」与「当前列定义」。
 *
 * 新加的列不能直接追加到末尾：用户看到的会是「操作」列后面多长出来两列。
 * 这里按列定义里的相对位置插入，新增列会出现在它声明的前一列之后。
 */
function mergeColumnOrder<T>(storedKeys: readonly string[], columns: readonly DataTableColumn<T>[]): string[] {
  const defaults = defaultOrder(columns)
  const known = new Set(defaults)
  const result = storedKeys.filter(key => known.has(key))
  if (result.length === 0) return defaults

  defaults.forEach((key, index) => {
    if (result.includes(key)) return

    let insertAt = 0
    for (let prev = index - 1; prev >= 0; prev--) {
      const prevIndex = result.indexOf(defaults[prev])
      if (prevIndex !== -1) {
        insertAt = prevIndex + 1
        break
      }
    }
    result.splice(insertAt, 0, key)
  })

  return result
}

export function DataTable<T>(props: DataTableProps<T>) {
  const {
    title,
    description,
    columns,
    rows,
    rowKey,
    storageKey: storageKeyProp,
    storageKeyPrefix,
    labels: labelsProp,
    loading = false,
    empty = null,
    toolbar,
    footer,
    searchable = true,
    filterMode = 'local',
    sort: controlledSort,
    onSortChange,
    skeletonRows = 6,
    className,
    emptyVariant = 'compact',
    showSummary = true,
    summaryTotal,
    selection,
    rowComponent: RowComponent,
    extraRows,
  } = props

  const t = useTranslate(messages)
  const isMobile = useIsMobile()
  const labels = useMemo<DataTableLabels>(() => ({
    columns: labelsProp?.columns ?? t('columns'),
    reset: labelsProp?.reset ?? t('reset'),
    search: labelsProp?.search ?? t('search'),
    filter: labelsProp?.filter ?? t('filter'),
    filterPlaceholder: labelsProp?.filterPlaceholder ?? t('filter_placeholder'),
    clearFilter: labelsProp?.clearFilter ?? t('clear_filter'),
    clearAllFilters: labelsProp?.clearAllFilters ?? t('clear_all_filters'),
    filteredSummary: labelsProp?.filteredSummary ?? ((visible, total) => {
      const prefix = t('filtered_summary')
      return `${prefix} ${visible} / ${total}`
    }),
    sortAsc: labelsProp?.sortAsc ?? t('sort_asc'),
    sortDesc: labelsProp?.sortDesc ?? t('sort_desc'),
    noResult: labelsProp?.noResult ?? t('no_result'),
  }), [labelsProp, t])

  const storageKey = storageKeyPrefix === undefined ? storageKeyProp : `${storageKeyPrefix}.${storageKeyProp}`

  const initial = useRef<TablePreference>(readPreference(storageKey))
  const [order, setOrder] = useState<string[]>(() => (
    mergeColumnOrder(initial.current.order ?? [], columns)
  ))
  const [hidden, setHidden] = useState<string[]>(() => initial.current.hidden ?? defaultHidden(columns))
  const [internalSort, setInternalSort] = useState<DataTableSort | null>(null)
  const sort = onSortChange === undefined ? internalSort : (controlledSort ?? null)
  const localSorting = onSortChange === undefined
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{
    key: string
    edge: 'before' | 'after'
  } | null>(null)
  const rootRef = useRef<HTMLElement>(null)
  const [pinnedShadow, setPinnedShadow] = useState(false)
  const [hScroll, setHScroll] = useState<{
    needed: boolean
    contentWidth: number
    viewportWidth: number
    scrollLeft: number
  }>({
    needed: false,
    contentWidth: 0,
    viewportWidth: 0,
    scrollLeft: 0,
  })
  const hScrollDragRef = useRef<{
    pointerId: number
    startX: number
    startScrollLeft: number
    trackWidth: number
    thumbWidth: number
  } | null>(null)

  // 列定义增删（例如权限变化）时补齐顺序，避免新列永远不出现
  useEffect(() => {
    const known = new Set(columns.map(column => column.key))
    setOrder(current => {
      const next = mergeColumnOrder(current, columns)
      return next.length === current.length && next.every((key, index) => key === current[index])
        ? current
        : next
    })
    setHidden(current => current.filter(key => known.has(key)))
  }, [columns])

  // 横向滚动时给右侧固定列加一道单侧阴影，提示它浮在内容之上
  useEffect(() => {
    const container = rootRef.current?.querySelector<HTMLElement>('[data-slot="table-container"]')
    if (!container) return

    const update = () => {
      const maxScroll = container.scrollWidth - container.clientWidth
      setPinnedShadow(maxScroll > 1 && container.scrollLeft < maxScroll - 1)
      setHScroll(current => (
        current.needed === (maxScroll > 1)
        && current.contentWidth === container.scrollWidth
        && current.viewportWidth === container.clientWidth
        && current.scrollLeft === (maxScroll > 1 ? container.scrollLeft : 0)
          ? current
          : {
              needed: maxScroll > 1,
              contentWidth: container.scrollWidth,
              viewportWidth: container.clientWidth,
              scrollLeft: maxScroll > 1 ? container.scrollLeft : 0,
            }
      ))
    }

    update()
    container.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(container)
    if (container.firstElementChild) observer.observe(container.firstElementChild)
    return () => {
      container.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [columns.length, hidden.length, rows.length, loading])

  const getTableContainer = () => (
    rootRef.current?.querySelector<HTMLElement>('[data-slot="table-container"]')
  )

  /**
   * 自定义 overlay 横向滚动条。
   *
   * 原生滚动条在 macOS/Chromium 上最小厚度是 11px，即使声明 4px 也会被撑成一条
   * 空白轨道，正好卡在表格和汇总栏之间。这里改成零高度容器里的 4px 滑块：
   * 不占布局、不出现白色轨道，同时保留拖动、点击跳转与滚动同步。
   */
  const handleHScrollPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const container = getTableContainer()
    if (!container) return

    const trackRect = event.currentTarget.getBoundingClientRect()
    const maxScroll = container.scrollWidth - container.clientWidth
    if (maxScroll <= 0 || trackRect.width <= 0) return

    const thumbWidth = Math.max(24, (container.clientWidth / container.scrollWidth) * trackRect.width)
    const thumbRange = Math.max(1, trackRect.width - thumbWidth)
    const isThumb = event.target instanceof Element
      && event.target.closest('[data-slot="table-hscroll-thumb"]') !== null

    if (!isThumb) {
      const targetLeft = Math.min(
        thumbRange,
        Math.max(0, event.clientX - trackRect.left - thumbWidth / 2),
      )
      container.scrollLeft = (targetLeft / thumbRange) * maxScroll
    }

    event.currentTarget.setPointerCapture(event.pointerId)
    hScrollDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: container.scrollLeft,
      trackWidth: trackRect.width,
      thumbWidth,
    }
    event.preventDefault()
  }

  const handleHScrollPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = hScrollDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const container = getTableContainer()
    if (!container) return

    const maxScroll = container.scrollWidth - container.clientWidth
    const thumbRange = drag.trackWidth - drag.thumbWidth
    if (maxScroll <= 0 || thumbRange <= 0) return

    const offset = ((event.clientX - drag.startX) / thumbRange) * maxScroll
    container.scrollLeft = Math.min(maxScroll, Math.max(0, drag.startScrollLeft + offset))
  }

  const endHScrollDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (hScrollDragRef.current?.pointerId !== event.pointerId) return
    hScrollDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const hScrollThumb = (() => {
    const trackWidth = Math.max(0, hScroll.viewportWidth - 16)
    const maxScroll = hScroll.contentWidth - hScroll.viewportWidth
    if (!hScroll.needed || trackWidth <= 0 || maxScroll <= 0) {
      return { width: 0, left: 0 }
    }
    const width = Math.min(trackWidth, Math.max(24, (hScroll.viewportWidth / hScroll.contentWidth) * trackWidth))
    const left = (hScroll.scrollLeft / maxScroll) * Math.max(0, trackWidth - width)
    return { width, left }
  })()

  const persist = (nextOrder: string[], nextHidden: string[]) => {
    writePreference(storageKey, { order: nextOrder, hidden: nextHidden })
  }

  const columnMap = useMemo(() => {
    const map = new Map<string, DataTableColumn<T>>()
    for (const column of columns) map.set(column.key, column)
    return map
  }, [columns])

  const orderedColumns = useMemo(
    () => order.map(key => columnMap.get(key)).filter((column): column is DataTableColumn<T> => column !== undefined),
    [order, columnMap],
  )

  const visibleColumns = useMemo(
    () => orderedColumns.filter(column => !hidden.includes(column.key)),
    [orderedColumns, hidden],
  )

  const localFiltering = filterMode === 'local'
  const activeFilters = useMemo(
    () => (localFiltering
      ? Object.entries(filters).filter(([, value]) => value.trim() !== '')
      : []),
    [filters, localFiltering],
  )
  const keyword = localFiltering ? search.trim().toLocaleLowerCase() : ''

  const searchableColumns = useMemo(
    () => columns.filter(column => column.filterValue),
    [columns],
  )

  const rowFuse = useMemo(() => {
    if (keyword === '' || searchableColumns.length === 0) return null
    return new Fuse(rows, {
      includeScore: true,
      threshold: 0.45,
      ignoreLocation: true,
      minMatchCharLength: 1,
      keys: searchableColumns.map(column => ({
        name: column.key,
        weight: column.filterWeight ?? 1,
        getFn: (row: T) => String(column.filterValue?.(row) ?? ''),
      })),
    })
  }, [keyword, rows, searchableColumns])

  const columnFuses = useMemo(() => {
    const map = new Map<string, Fuse<{ row: T; text: string }>>()
    for (const [key] of activeFilters) {
      const column = columnMap.get(key)
      if (!column?.filterValue) continue
      map.set(key, new Fuse(
        rows.map(row => ({ row, text: String(column.filterValue?.(row) ?? '') })),
        { keys: ['text'], includeScore: true, threshold: 0.45, ignoreLocation: true, minMatchCharLength: 1 },
      ))
    }
    return map
  }, [activeFilters, columnMap, rows])

  const filteredRows = useMemo(() => {
    let result = [...rows]

    if (keyword !== '' && rowFuse) {
      result = rowFuse.search(search.trim()).map(hit => hit.item)
    }

    for (const [key, value] of activeFilters) {
      const needle = value.trim().toLocaleLowerCase()
      if (needle === '') continue
      const fuse = columnFuses.get(key)
      if (fuse) {
        const matched = new Set(fuse.search(value.trim()).map(hit => hit.item.row))
        result = result.filter(row => matched.has(row))
      }
    }

    if (sort && localSorting) {
      const column = columnMap.get(sort.key)
      if (column?.sortValue) {
        const direction = sort.order === 'asc' ? 1 : -1
        result = result.sort((left, right) => {
          const a = column.sortValue?.(left)
          const b = column.sortValue?.(right)
          if (a === b) return 0
          // 空值始终沉底，升序降序都不打断视线
          if (a === null || a === undefined) return 1
          if (b === null || b === undefined) return -1
          if (typeof a === 'number' && typeof b === 'number') return (a - b) * direction
          return String(a).localeCompare(String(b), 'zh-Hans-CN') * direction
        })
      }
    }

    return result
  }, [rows, keyword, activeFilters, sort, localSorting, columnMap, rowFuse, columnFuses])

  const isRowSelectable = selection?.isRowSelectable
  const selectedKeys = selection?.selectedKeys
  const selectableRows = useMemo(
    () => (selection === undefined
      ? []
      : filteredRows.filter(row => isRowSelectable?.(row) ?? true)),
    [selection, filteredRows, isRowSelectable],
  )
  const selectedVisibleCount = useMemo(
    () => selectableRows.reduce(
      (count, row) => (selectedKeys?.has(rowKey(row)) === true ? count + 1 : count),
      0,
    ),
    [rowKey, selectableRows, selectedKeys],
  )
  const allSelected = selectableRows.length > 0 && selectedVisibleCount === selectableRows.length
  const someSelected = selectedVisibleCount > 0 && !allSelected

  const toggleAllSelected = (checked: boolean) => {
    if (selection === undefined) return
    const next = new Set(selection.selectedKeys)
    for (const row of selectableRows) {
      const key = rowKey(row)
      if (checked) next.add(key)
      else next.delete(key)
    }
    selection.onSelectedKeysChange(next)
  }

  const toggleRowSelected = (key: string, checked: boolean) => {
    if (selection === undefined) return
    const next = new Set(selection.selectedKeys)
    if (checked) next.add(key)
    else next.delete(key)
    selection.onSelectedKeysChange(next)
  }

  const toggleSort = (column: DataTableColumn<T>) => {
    if (!column.sortValue) return
    const key = column.sortKey ?? column.key
    const next = sort?.key !== key
      ? { key, order: 'asc' as const }
      : sort.order === 'asc'
        ? { key, order: 'desc' as const }
        : null
    if (onSortChange === undefined) {
      setInternalSort(next)
    } else {
      onSortChange(next)
    }
  }

  const toggleColumn = (key: string, visible: boolean) => {
    setHidden(current => {
      const next = visible ? current.filter(item => item !== key) : [...current, key]
      persist(order, next)
      return next
    })
  }

  const reset = () => {
    const nextOrder = defaultOrder(columns)
    const nextHidden = defaultHidden(columns)
    setOrder(nextOrder)
    setHidden(nextHidden)
    persist(nextOrder, nextHidden)
  }

  const moveColumn = (fromKey: string, toKey: string, edge: 'before' | 'after') => {
    if (fromKey === toKey) return
    setOrder(current => {
      const next = [...current]
      const from = next.indexOf(fromKey)
      const targetIndex = next.indexOf(toKey)
      if (from < 0 || targetIndex < 0) return current
      next.splice(from, 1)
      const withoutFromTargetIndex = next.indexOf(toKey)
      const insertAt = edge === 'after' ? withoutFromTargetIndex + 1 : withoutFromTargetIndex
      next.splice(insertAt, 0, fromKey)
      persist(next, hidden)
      return next
    })
  }

  const setFilter = (key: string, value: string) => {
    setFilters(current => {
      const next = { ...current }
      if (value.trim() === '') delete next[key]
      else next[key] = value
      return next
    })
  }

  const isEmpty = filteredRows.length === 0
    && extraRows === undefined
    && !(loading && rows.length === 0)
  const pinnedShadowClass = pinnedShadow
    ? 'shadow-[-8px_0_10px_-8px_rgba(15,23,42,0.28)]'
    : ''

  const renderSortIcon = (column: DataTableColumn<T>) => {
    if (!column.sortValue) return null
    if (sort?.key !== (column.sortKey ?? column.key)) {
      return <ArrowUpDownIcon className="size-3 text-muted-foreground/50" aria-hidden="true" />
    }
    if (sort.order === 'asc') return <ArrowUpIcon className="size-3" aria-hidden="true" />
    return <ArrowDownIcon className="size-3" aria-hidden="true" />
  }

  const renderCell = (row: T, column: DataTableColumn<T>): ReactNode => (
    <TableCell
      key={column.key}
      className={mergeClassNames(
        column.align === 'right' && 'text-right',
        column.className,
        isPinnedRightColumn(column)
          && mergeClassNames(
            'sticky right-0 z-[1] bg-inherit',
            pinnedShadowClass,
          ),
      )}
    >
      {column.cell(row)}
    </TableCell>
  )

  const renderSelectionCell = (row: T): ReactNode => (
    selection === undefined
      ? null
      : (
          <TableCell className="w-10">
            <span className="flex items-center">
              <Checkbox
                checked={selection.selectedKeys.has(rowKey(row))}
                disabled={selection.disabled === true
                  || (selection.isRowSelectable !== undefined && !selection.isRowSelectable(row))}
                onCheckedChange={checked => toggleRowSelected(rowKey(row), checked === true)}
                onClick={event => event.stopPropagation()}
                aria-label={selection.selectRowLabel?.(row) ?? t('select_row')}
              />
            </span>
          </TableCell>
        )
  )

  const renderRow = (row: T, index: number): ReactNode => {
    if (RowComponent !== undefined) {
      return (
        <RowComponent
          key={rowKey(row)}
          row={row}
          index={index}
          rowKey={rowKey(row)}
          columns={visibleColumns}
          renderCell={column => renderCell(row, column)}
          selectionCell={renderSelectionCell(row)}
          className="group/row bg-card"
        />
      )
    }

    return (
      <TableRow key={rowKey(row)} className="group/row bg-card">
        {renderSelectionCell(row)}
        {visibleColumns.map(column => renderCell(row, column))}
      </TableRow>
    )
  }

  return (
    <SurfaceCardShell ref={rootRef} className={mergeClassNames('w-full', className)}>
      {/* 工具条始终使用 SurfaceCardHeader 的固定高度，控件只在内容区垂直居中。 */}
      <SurfaceCardHeader
        contentInset
        className="flex-nowrap justify-between gap-2 bg-(--cf-surface-recessed) px-3"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {(title !== undefined || description !== undefined) && (
            <div className="flex min-w-0 items-center gap-2">
              {title !== undefined && (
                <h2 className="shrink-0 text-ui-sm font-medium text-muted-foreground">{title}</h2>
              )}
              {description !== undefined && (
                <p className="hidden min-w-0 truncate text-ui-2xs text-muted-foreground md:block">{description}</p>
              )}
            </div>
          )}
          {activeFilters.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => setFilters({})}
            >
              <XIcon className="size-3.5" aria-hidden="true" />
              {labels.clearAllFilters}
            </Button>
          )}
          {(keyword !== '' || activeFilters.length > 0) && labels.filteredSummary && (
            <span className="shrink-0 text-ui-2xs tabular-nums text-muted-foreground">
              {labels.filteredSummary(filteredRows.length, rows.length)}
            </span>
          )}
        </div>
        <div className="ml-auto flex min-w-0 items-center justify-end gap-1">
          {searchable && localFiltering && (
            <div className="relative w-64 min-w-32 max-w-[45vw]">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder={labels.search}
                aria-label={labels.search}
                className="bg-background pl-8"
              />
            </div>
          )}
          {toolbar}
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline">
                <Columns3Icon className="size-3.5" aria-hidden="true" />
                {labels.columns}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-2">
              <div className="flex items-center justify-between px-1.5 pb-1.5">
                <span className="text-ui-xs font-medium text-muted-foreground">{labels.columns}</span>
                <Button type="button" variant="ghost" size="xs" onClick={reset}>
                  <RotateCcwIcon className="size-3" aria-hidden="true" />
                  {labels.reset}
                </Button>
              </div>
              <div className="max-h-64 space-y-0.5 overflow-y-auto">
                {orderedColumns.map(column => {
                  const hideable = column.canHide !== false
                  const draggable = column.draggable !== false
                  const checked = !hidden.includes(column.key)
                  return (
                    <label
                      key={column.key}
                      data-slot="column-setting-row"
                      draggable={draggable}
                      className={mergeClassNames(
                        'relative flex items-center gap-2 rounded-(--radius-ui-xs) px-1.5 py-1.5 text-ui-xs',
                        draggable && 'cursor-grab active:cursor-grabbing',
                        hideable && 'hover:bg-muted/60',
                        !hideable && 'cursor-not-allowed opacity-60',
                        draggingKey === column.key && 'opacity-50',
                        dropTarget?.key === column.key
                          && draggingKey !== column.key
                          && "after:absolute after:inset-x-1 after:h-0.5 after:rounded-full after:bg-brand after:content-['']",
                        dropTarget?.key === column.key
                          && dropTarget.edge === 'before'
                          && 'after:top-0',
                        dropTarget?.key === column.key
                          && dropTarget.edge === 'after'
                          && 'after:bottom-0',
                      )}
                      onDragStart={(event) => {
                        if (!draggable) {
                          event.preventDefault()
                          return
                        }
                        setDraggingKey(column.key)
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', column.key)
                      }}
                      onDragOver={(event) => {
                        if (!draggingKey || draggingKey === column.key) return
                        event.preventDefault()
                        const bounds = event.currentTarget.getBoundingClientRect()
                        setDropTarget({
                          key: column.key,
                          edge: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after',
                        })
                      }}
                      onDragLeave={() => {
                        setDropTarget(current => (current?.key === column.key ? null : current))
                      }}
                      onDrop={(event) => {
                        if (!draggable) return
                        event.preventDefault()
                        const from = draggingKey ?? event.dataTransfer.getData('text/plain')
                        const edge = dropTarget?.key === column.key ? dropTarget.edge : 'before'
                        if (from) moveColumn(from, column.key, edge)
                        setDraggingKey(null)
                        setDropTarget(null)
                      }}
                      onDragEnd={() => {
                        setDraggingKey(null)
                        setDropTarget(null)
                      }}
                    >
                      {draggable ? (
                        <GripVerticalIcon
                          className="size-3.5 shrink-0 text-muted-foreground/45"
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="size-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <Checkbox
                        checked={checked}
                        disabled={!hideable || (checked && visibleColumns.length <= 1)}
                        onCheckedChange={value => toggleColumn(column.key, value === true)}
                      />
                      <span className="min-w-0 flex-1 truncate">{column.header}</span>
                    </label>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </SurfaceCardHeader>

      <SurfaceCardBody contentInset className="overflow-hidden p-0">
        {/*
          与 Cloudflare 控制台一致：单元格用 12px 内边距，保证 1274 宽度下核心列不被挤出。
          横向滚动只保留卡片底部那条同步滚动条，因此隐藏表格容器的原生横向滚动条，避免出现两条。
        */}
        <Table
          className="min-w-full [&_td]:px-3 [&_th]:px-3"
          containerClassName="[scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
        <TableHeader>
          <TableRow>
            {selection !== undefined && (
              <TableHead className="w-10">
                <span className="flex items-center">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                    disabled={selection.disabled === true || selectableRows.length === 0}
                    onCheckedChange={checked => toggleAllSelected(checked === true)}
                    aria-label={selection.selectAllLabel ?? t('select_all')}
                  />
                </span>
              </TableHead>
            )}
            {visibleColumns.map((column) => {
              const sortable = Boolean(column.sortValue)
              const filterable = localFiltering && Boolean(column.filterValue)
              const activeFilter = (filters[column.key] ?? '').trim() !== ''
              const ariaSort = sort?.key === (column.sortKey ?? column.key)
                ? (sort.order === 'asc' ? 'ascending' : 'descending')
                : 'none'
              const draggable = column.draggable !== false
              const compactMobileActions = isMobile && isImplicitActionsColumn(column)
              const pinnedRight = isPinnedRightColumn(column)
              const minWidth = compactMobileActions
                ? MOBILE_ACTION_COLUMN_MIN_WIDTH
                : column.minWidth

              return (
                <TableHead
                  key={column.key}
                  aria-sort={sortable ? ariaSort : undefined}
                  style={minWidth === undefined || filteredRows.length === 0
                    ? undefined
                    : { minWidth }}
                  className={mergeClassNames(
                    'group/head sticky top-0 z-[2] select-none',
                    column.align === 'right' && 'text-right',
                    column.headerClassName,
                    draggingKey === column.key && 'opacity-50',
                    dropTarget?.key === column.key
                      && draggingKey !== column.key
                      && "bg-brand/10 ring-1 ring-inset ring-brand/30 after:absolute after:inset-y-1 after:w-0.5 after:rounded-full after:bg-brand after:content-['']",
                    dropTarget?.key === column.key
                      && dropTarget.edge === 'before'
                      && 'after:left-0',
                    dropTarget?.key === column.key
                      && dropTarget.edge === 'after'
                      && 'after:right-0',
                    pinnedRight && mergeClassNames('right-0 z-[3] bg-background', pinnedShadowClass),
                  )}
                  draggable={draggable}
                  onDragStart={(event) => {
                    if (!draggable) return
                    setDraggingKey(column.key)
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', column.key)
                  }}
                  onDragOver={(event) => {
                    if (!draggingKey || draggingKey === column.key) return
                    event.preventDefault()
                    const bounds = event.currentTarget.getBoundingClientRect()
                    setDropTarget({
                      key: column.key,
                      edge: event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after',
                    })
                  }}
                  onDragLeave={() => setDropTarget(current => (current?.key === column.key ? null : current))}
                  onDrop={(event) => {
                    event.preventDefault()
                    const from = draggingKey ?? event.dataTransfer.getData('text/plain')
                    const edge = dropTarget?.key === column.key ? dropTarget.edge : 'before'
                    if (from) moveColumn(from, column.key, edge)
                    setDraggingKey(null)
                    setDropTarget(null)
                  }}
                  onDragEnd={() => {
                    setDraggingKey(null)
                    setDropTarget(null)
                  }}
                >
                  <div className={mergeClassNames('flex min-w-0 items-center gap-1', column.align === 'right' && 'justify-end')}>
                    <div
                      data-slot="column-header-content"
                      className={mergeClassNames(
                        'flex min-w-0 items-center gap-1',
                        column.align === 'right' && 'justify-end',
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(column)}
                          className="flex min-w-0 items-center gap-1 rounded-(--radius-ui-xs) px-0.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                          title={sort?.key === (column.sortKey ?? column.key) && sort.order === 'asc' ? labels.sortDesc : labels.sortAsc}
                        >
                          <span className="truncate">{column.header}</span>
                          {renderSortIcon(column)}
                        </button>
                      ) : (
                        <span className={mergeClassNames('truncate', compactMobileActions && 'sr-only')}>
                          {column.header}
                        </span>
                      )}
                    </div>
                    {filterable && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label={labels.filter}
                            className={mergeClassNames(
                              'rounded-(--radius-ui-xs) p-0.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                              activeFilter ? 'text-brand' : 'text-muted-foreground/40 hover:text-muted-foreground',
                            )}
                          >
                            <FilterIcon className="size-3" aria-hidden="true" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-56 p-2">
                          <div className="space-y-2">
                            <p className="px-0.5 text-ui-2xs font-medium text-muted-foreground">{labels.filter}</p>
                            <Input
                              autoFocus
                              value={filters[column.key] ?? ''}
                              onChange={event => setFilter(column.key, event.target.value)}
                              placeholder={labels.filterPlaceholder}
                              aria-label={`${labels.filter}: ${String(column.header)}`}
                              className="h-8 text-ui-xs"
                            />
                            {activeFilter && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="w-full justify-start"
                                onClick={() => setFilter(column.key, '')}
                              >
                                <XIcon className="size-3.5" aria-hidden="true" />
                                {labels.clearFilter}
                              </Button>
                            )}
                          </div>
                        </PopoverContent>
                      </Popover>
                    )}
                    {draggable && (
                      <GripVerticalIcon
                        className={mergeClassNames(
                          'pointer-events-none absolute top-1/2 size-3 -translate-y-1/2 cursor-grab text-muted-foreground/35 opacity-0 transition-opacity group-hover/head:opacity-100',
                          column.align === 'right' ? 'left-0.5' : 'right-0.5',
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        {!isEmpty && (
          <TableBody>
            {loading && rows.length === 0 ? (
              Array.from({ length: skeletonRows }).map((_, rowIndex) => (
                <TableRow key={`skeleton-${rowIndex}`} className="group/row bg-card">
                  {selection !== undefined && (
                    <TableCell className="w-10">
                      <div className="size-4 animate-pulse rounded bg-muted" />
                    </TableCell>
                  )}
                  {visibleColumns.map(column => (
                    <TableCell
                      key={column.key}
                      className={mergeClassNames(
                        column.className,
                        isPinnedRightColumn(column)
                          && mergeClassNames(
                            'sticky right-0 z-[1] bg-inherit',
                            pinnedShadowClass,
                          ),
                      )}
                    >
                      <div className="h-4 w-full max-w-40 animate-pulse rounded bg-muted" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              filteredRows.map(renderRow)
            )}
            {extraRows}
          </TableBody>
        )}
        </Table>
        {isEmpty && (
          <div data-slot="table-empty" className="flex min-h-60 items-center justify-center px-4 py-10">
            {rows.length === 0 ? (
              emptyVariant === 'compact' && empty !== null
                ? <div className="w-full [&>div]:min-h-0">{empty}</div>
                : empty
            ) : (
              <p className="text-center text-ui-sm text-muted-foreground">{labels.noResult}</p>
            )}
          </div>
        )}
        {hScroll.needed && (
          /*
           * 横向滚动条做零高度 overlay：不占布局，也不会因为原生滚动条最小厚度
           * 撑出一条白色轨道。滑块覆盖在表格最后一行底部 4px 上。
           */
          <div className="relative z-20 h-0">
            <div
              data-slot="table-hscroll"
              aria-hidden="true"
              className="absolute inset-x-2 bottom-0 h-1 cursor-pointer touch-none"
              onPointerDown={handleHScrollPointerDown}
              onPointerMove={handleHScrollPointerMove}
              onPointerUp={endHScrollDrag}
              onPointerCancel={endHScrollDrag}
            >
              <div
                data-slot="table-hscroll-thumb"
                className="absolute top-0 h-1 rounded-full bg-(--cf-line-strong)/70 transition-colors hover:bg-(--cf-line-strong)"
                style={{
                  width: hScrollThumb.width,
                  transform: `translateX(${hScrollThumb.left}px)`,
                }}
              />
            </div>
          </div>
        )}
        {footer ?? (showSummary
          ? <DataTableSummary total={summaryTotal ?? rows.length} visible={filteredRows.length} />
          : null)}
      </SurfaceCardBody>
    </SurfaceCardShell>
  )
}
