import {
  DateFilterEditor,
  DateRangeFilterEditor,
  MultiSelectFilterEditor,
  SelectFilterEditor,
  SortFilterEditor,
  SwitchFilterEditor,
  TextFilterEditor,
} from './editors.js'

import type { FilterSelectOption, FilterSortDirection, FilterSortValue } from './editors.js'
import type { DateRangePreset, DateRangeValue } from '../date-range-picker/index.js'
import type { FilterFieldDefinition } from './filter-bar.js'
import type { Locale } from 'react-day-picker'
import type { ReactElement } from 'react'

/** 所有预置字段共有的定义项 */
export interface FilterFieldBaseOptions {
  /** 唯一键，与业务侧状态字段对应 */
  key: string
  /** 显示名 */
  label: string
  pinned?: boolean
  defaultActive?: boolean
  placeholder?: string
  editorWidth?: number
  /** 文本条件停止输入后提交的等待时间，默认 3 秒 */
  debounceMs?: number
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 用本地时区格式化为 `YYYY-MM-DD`，避免 `toISOString()` 的 UTC 偏移 */
export function formatFilterDate(value: Date): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

function formatDateRange(value: DateRangeValue): string {
  const from = value.from === undefined ? undefined : formatFilterDate(value.from)
  const to = value.to === undefined ? undefined : formatFilterDate(value.to)
  if (from !== undefined && to !== undefined) return `${from} ~ ${to}`
  if (from !== undefined) return `${from} ~`
  if (to !== undefined) return `~ ${to}`
  return ''
}

export interface TextFilterFieldOptions extends FilterFieldBaseOptions {
  value: string
  onChange(value: string): void
  /** 编辑器输入框的占位文案 */
  inputPlaceholder?: string
}

/** 文本条件：空串视为不筛选，摘要显示去空格后的值 */
export function createTextFilterField(options: TextFilterFieldOptions): FilterFieldDefinition {
  const { value, onChange, inputPlaceholder, debounceMs, ...base } = options
  const trimmed = value.trim()

  return {
    ...base,
    active: trimmed !== '',
    summary: trimmed,
    placeholder: base.placeholder,
    onRemove: () => { onChange('') },
    renderEditor: (close): ReactElement => (
      <TextFilterEditor
        value={value}
        onChange={onChange}
        close={close}
        placeholder={inputPlaceholder}
        debounceMs={debounceMs}
      />
    ),
  }
}

export interface DateFilterFieldOptions extends FilterFieldBaseOptions {
  value: Date | undefined
  onChange(value: Date | undefined): void
  format?(value: Date): string
  locale?: Locale
}

/** 单日期条件：选中某一天即生成 chip */
export function createDateFilterField(options: DateFilterFieldOptions): FilterFieldDefinition {
  const { value, onChange, format = formatFilterDate, locale, ...base } = options

  return {
    ...base,
    active: value !== undefined,
    summary: value === undefined ? '' : format(value),
    placeholder: base.placeholder,
    onRemove: () => { onChange(undefined) },
    renderEditor: (close): ReactElement => (
      <DateFilterEditor value={value} onChange={onChange} close={close} locale={locale} />
    ),
  }
}

export interface DateRangeFilterFieldOptions extends FilterFieldBaseOptions {
  value: DateRangeValue | undefined
  onChange(value: DateRangeValue | undefined): void
  format?(value: DateRangeValue): string
  locale?: Locale
  maxDays?: number
  disableFuture?: boolean
  presets?: readonly DateRangePreset[] | false
}

/** 日期范围条件：起止任一端有值即生效，摘要兼容只选了单端的情况 */
export function createDateRangeFilterField(options: DateRangeFilterFieldOptions): FilterFieldDefinition {
  const {
    value,
    onChange,
    format = formatDateRange,
    locale,
    maxDays,
    disableFuture,
    presets,
    ...base
  } = options
  const active = value !== undefined && (value.from !== undefined || value.to !== undefined)

  return {
    ...base,
    active,
    summary: active && value !== undefined ? format(value) : '',
    placeholder: base.placeholder,
    editorWidth: base.editorWidth ?? 620,
    editorFlush: true,
    onRemove: () => { onChange(undefined) },
    renderEditor: (close): ReactElement => (
      <DateRangeFilterEditor
        value={value}
        onChange={onChange}
        close={close}
        locale={locale}
        maxDays={maxDays}
        disableFuture={disableFuture}
        presets={presets}
      />
    ),
  }
}

export interface SelectFilterFieldOptions<T extends string> extends FilterFieldBaseOptions {
  value: T | undefined
  options: readonly FilterSelectOption<T>[]
  onChange(value: T | undefined): void
  searchable?: boolean
  /** 传了才显示「不筛选」项，例如「全部状态」 */
  allLabel?: string
}

/** 单选条件：`undefined` 表示不筛选；加入时默认切到第一个选项 */
export function createSelectFilterField<T extends string>(options: SelectFilterFieldOptions<T>): FilterFieldDefinition {
  const { value, options: items, onChange, searchable, allLabel, ...base } = options
  const selected = items.find((item) => item.value === value)
  const first = items[0]

  return {
    ...base,
    active: value !== undefined,
    summary: selected?.summary ?? selected?.label ?? '',
    placeholder: base.placeholder ?? allLabel,
    onRemove: () => { onChange(undefined) },
    onAdd: first === undefined ? undefined : () => { onChange(first.value) },
    renderEditor: (close): ReactElement => (
      <SelectFilterEditor
        options={items}
        value={value}
        onChange={onChange}
        close={close}
        searchable={searchable}
        allLabel={allLabel}
      />
    ),
  }
}

function summarizeSelection<T extends string>(options: readonly FilterSelectOption<T>[], value: readonly T[]): string {
  const labels = options
    .filter((option) => value.includes(option.value))
    .map((option) => option.label)
  if (labels.length === 0) return value.length === 0 ? '' : String(value.length)
  if (labels.length <= 2) return labels.join(', ')
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`
}

export interface MultiSelectFilterFieldOptions<T extends string> extends FilterFieldBaseOptions {
  value: readonly T[]
  options: readonly FilterSelectOption<T>[]
  onChange(value: readonly T[]): void
  searchable?: boolean
}

/** 多选条件：空数组视为不筛选，摘要最多展开两项 */
export function createMultiSelectFilterField<T extends string>(
  options: MultiSelectFilterFieldOptions<T>,
): FilterFieldDefinition {
  const { value, options: items, onChange, searchable, ...base } = options

  return {
    ...base,
    active: value.length > 0,
    summary: summarizeSelection(items, value),
    placeholder: base.placeholder,
    onRemove: () => { onChange([]) },
    renderEditor: (close): ReactElement => (
      <MultiSelectFilterEditor
        options={items}
        value={value}
        onChange={onChange}
        close={close}
        searchable={searchable}
      />
    ),
  }
}

export interface SortFilterFieldOptions<T extends string> extends FilterFieldBaseOptions {
  value: FilterSortValue<T> | undefined
  options: readonly FilterSelectOption<T>[]
  onChange(value: FilterSortValue<T> | undefined): void
  /** 加入条件时使用的方向 */
  defaultDirection?: FilterSortDirection
  /** 摘要里的方向文案；不传时使用与语言无关的方向箭头 */
  directionLabels?: Readonly<Record<FilterSortDirection, string>>
}

/** 排序条件：`undefined` 表示沿用数据源顺序；加入时默认选中第一个字段 */
export function createSortFilterField<T extends string>(options: SortFilterFieldOptions<T>): FilterFieldDefinition {
  const {
    value,
    options: items,
    onChange,
    defaultDirection = 'asc',
    directionLabels = { asc: '↑', desc: '↓' },
    ...base
  } = options
  const selected = items.find((item) => item.value === value?.key)
  const first = items[0]

  return {
    ...base,
    active: value !== undefined,
    summary: selected === undefined || value === undefined
      ? ''
      : `${selected.label} ${directionLabels[value.direction]}`,
    placeholder: base.placeholder,
    onRemove: () => { onChange(undefined) },
    onAdd: first === undefined
      ? undefined
      : () => { onChange({ key: first.value, direction: defaultDirection }) },
    renderEditor: (close): ReactElement => (
      <SortFilterEditor
        options={items}
        value={value}
        onChange={onChange}
        close={close}
        defaultDirection={defaultDirection}
      />
    ),
  }
}

export interface SwitchFilterFieldOptions extends FilterFieldBaseOptions {
  checked: boolean
  onChange(checked: boolean): void
  /** 打开时的 chip 摘要 */
  summaryOn?: string
  /** 关闭时的 chip 占位文案 */
  summaryOff?: string
  /** 编辑器里的说明文案，默认用 `label` */
  switchLabel?: string
}

/** 开关条件：打开即生效，关闭即移出筛选；加入条件等于打开开关 */
export function createSwitchFilterField(options: SwitchFilterFieldOptions): FilterFieldDefinition {
  const {
    checked,
    onChange,
    summaryOn = '✓',
    summaryOff = '',
    switchLabel,
    ...base
  } = options

  return {
    ...base,
    active: checked,
    summary: checked ? summaryOn : '',
    placeholder: base.placeholder ?? summaryOff,
    onRemove: () => { onChange(false) },
    onAdd: () => { onChange(true) },
    // 开关切换后浮层保持打开，方便反复对比；收起交给点外部或 Esc
    renderEditor: (): ReactElement => (
      <SwitchFilterEditor
        checked={checked}
        label={switchLabel ?? options.label}
        onChange={onChange}
      />
    ),
  }
}
