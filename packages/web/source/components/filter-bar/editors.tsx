import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { Button } from '../../ui/button.js'
import { Calendar } from '../../ui/calendar.js'
import { Input } from '../../ui/input.js'
import { createFuzzySearch } from '../../utils/fuzzy/index.js'
import { useDebouncedCallback } from '../../hooks/use-debounced-callback/index.js'
import { Switch } from '../../ui/switch.js'
import { DateRangePicker } from '../date-range-picker/index.js'
import { useDayPickerLocale } from '../date-range-picker/use-day-picker-locale.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'

import type { ReactElement, ReactNode } from 'react'
import type { Locale } from 'react-day-picker'
import type { DateRangePreset, DateRangeValue } from '../date-range-picker/index.js'
import { filterBarMessages } from './messages.js'

/** 下拉筛选项；`value` 交给业务状态持有，组件只负责显示与回调 */
export interface FilterSelectOption<T extends string = string> {
  value: T
  label: string
  /** chip 上使用的短摘要；缺省时回退到 label，适合名称长、Key 短的业务引用 */
  summary?: string
}

export interface TextFilterEditorProps {
  value: string
  onChange(value: string): void
  close(): void
  placeholder?: string
  /** 输入型条件的统一等待时间；默认 3 秒 */
  debounceMs?: number
}

/**
 * 文本筛选编辑器。
 *
 * 输入期间只更新本地草稿，连续停止输入 3 秒后才把条件提交给业务层；
 * 回车、关闭浮层或卸载组件时会立即提交最后一次草稿，保证不丢条件。
 */
export function TextFilterEditor(props: TextFilterEditorProps): ReactElement {
  const { value, onChange, close, placeholder, debounceMs } = props
  const t = useTranslate(filterBarMessages)
  const effectivePlaceholder = placeholder ?? t('input_keyword')
  const [draft, setDraft] = useState(value)
  const debouncedChange = useDebouncedCallback(onChange, debounceMs)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const commitAndClose = (): void => {
    debouncedChange.flush()
    close()
  }

  return (
    <Input
      autoFocus
      value={draft}
      placeholder={effectivePlaceholder}
      aria-label={effectivePlaceholder}
      className="h-8 w-full"
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        debouncedChange.run(next)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commitAndClose()
      }}
    />
  )
}

export interface DateFilterEditorProps {
  value: Date | undefined
  onChange(value: Date | undefined): void
  close(): void
  locale?: Locale
}

/** 单日期筛选编辑器：选中即收起 */
export function DateFilterEditor(props: DateFilterEditorProps): ReactElement {
  const { value, onChange, close, locale: requestedLocale } = props
  const locale = useDayPickerLocale(requestedLocale)
  return (
    <Calendar
      autoFocus
      mode="single"
      locale={locale}
      selected={value}
      onSelect={(date) => {
        onChange(date)
        if (date !== undefined) close()
      }}
    />
  )
}

export interface DateRangeFilterEditorProps {
  value: DateRangeValue | undefined
  onChange(value: DateRangeValue | undefined): void
  close(): void
  locale?: Locale
  /** 单次可选的最大自然日跨度 */
  maxDays?: number
  /** 记录类查询通常不需要未来日期 */
  disableFuture?: boolean
  /** 覆盖默认的「最近 7 / 30 天」预设 */
  presets?: readonly DateRangePreset[] | false
}

/**
 * FilterBar 对公共 DateRangePicker 的薄适配。
 *
 * 日期范围本身由 `components/date-range-picker` 拥有；这里只负责把确认动作
 * 转成关闭 chip 浮层，避免业务页面为了复用日历而伪造 FilterField。
 */
export function DateRangeFilterEditor(props: DateRangeFilterEditorProps): ReactElement {
  const {
    value,
    onChange,
    close,
    locale: requestedLocale,
    maxDays,
    disableFuture = false,
    presets,
  } = props
  const locale = useDayPickerLocale(requestedLocale)

  return (
    <DateRangePicker
      value={value}
      onChange={onChange}
      onClose={close}
      locale={locale}
      maxDays={maxDays}
      disableFuture={disableFuture}
      presets={presets}
    />
  )
}

export interface SelectFilterEditorProps<T extends string> {
  options: readonly FilterSelectOption<T>[]
  value: T | undefined
  onChange(value: T | undefined): void
  close(): void
  /** 选项较多时打开搜索框 */
  searchable?: boolean
  /** 传了才显示「不筛选」选项 */
  allLabel?: string
}

interface OptionSearchProps {
  value: string
  onChange(value: string): void
}

function OptionSearch(props: OptionSearchProps): ReactElement {
  const t = useTranslate(filterBarMessages)
  return (
    <Input
      autoFocus
      value={props.value}
      placeholder={t('search_options')}
      aria-label={t('search_options')}
      className="h-8"
      onChange={(event) => { props.onChange(event.target.value) }}
    />
  )
}

function matchOptions<T extends string>(options: readonly FilterSelectOption<T>[], query: string): readonly FilterSelectOption<T>[] {
  if (query.trim() === '') return options
  const search = createFuzzySearch(options.flatMap(option => [
    { item: option, text: option.label, weight: 1 },
    { item: option, text: option.value, weight: 0.7 },
  ]))
  return search(query)
}

interface OptionRowProps {
  selected: boolean
  onPick(): void
  children: ReactNode
}

function OptionRow(props: OptionRowProps): ReactElement {
  return (
    <button
      type="button"
      role="option"
      aria-selected={props.selected}
      className={mergeClassNames(
        'flex w-full min-w-0 items-center gap-2 rounded-(--radius-ui-sm) px-2 py-1.5 text-left text-sm outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground',
        props.selected && 'font-medium',
      )}
      onClick={props.onPick}
    >
      <Check
        className={mergeClassNames(
          'size-4 shrink-0',
          props.selected ? 'opacity-100' : 'opacity-0',
        )}
      />
      <span className="min-w-0 flex-1 truncate">{props.children}</span>
    </button>
  )
}

interface OptionListProps<T extends string> {
  options: readonly FilterSelectOption<T>[]
  isSelected(option: FilterSelectOption<T>): boolean
  onPick(option: FilterSelectOption<T>): void
  emptyText: string
}

function OptionList<T extends string>(props: OptionListProps<T>): ReactElement {
  if (props.options.length === 0) {
    return <p className="px-2 py-3 text-center text-sm text-muted-foreground">{props.emptyText}</p>
  }
  return (
    <>
      {props.options.map((option) => (
        <OptionRow
          key={option.value}
          selected={props.isSelected(option)}
          onPick={() => { props.onPick(option) }}
        >
          {option.label}
        </OptionRow>
      ))}
    </>
  )
}

/** 单选筛选编辑器：点中选项即收起；支持可选的「全部」项与搜索 */
export function SelectFilterEditor<T extends string>(props: SelectFilterEditorProps<T>): ReactElement {
  const { options, value, onChange, close, searchable = false, allLabel } = props
  const t = useTranslate(filterBarMessages)
  const [query, setQuery] = useState('')
  const matched = matchOptions(options, query)

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      {searchable ? <OptionSearch value={query} onChange={setQuery} /> : null}
      <div role="listbox" className="flex max-h-64 min-w-0 flex-col overflow-y-auto">
        {allLabel === undefined ? null : (
          <OptionRow
            selected={value === undefined}
            onPick={() => {
              onChange(undefined)
              close()
            }}
          >
            {allLabel}
          </OptionRow>
        )}
        <OptionList
          options={matched}
          isSelected={(option) => option.value === value}
          onPick={(option) => {
            onChange(option.value)
            close()
          }}
          emptyText={t('no_match')}
        />
      </div>
    </div>
  )
}

export interface MultiSelectFilterEditorProps<T extends string> {
  options: readonly FilterSelectOption<T>[]
  value: readonly T[]
  onChange(value: readonly T[]): void
  close(): void
  searchable?: boolean
}

/** 多选筛选编辑器：点选不收起，可在浮层内继续挑选、搜索和清空 */
export function MultiSelectFilterEditor<T extends string>(props: MultiSelectFilterEditorProps<T>): ReactElement {
  const { options, value, onChange, close, searchable = false } = props
  const t = useTranslate(filterBarMessages)
  const [query, setQuery] = useState('')
  const matched = matchOptions(options, query)

  const toggle = (option: FilterSelectOption<T>): void => {
    onChange(
      value.includes(option.value)
        ? value.filter((item) => item !== option.value)
        : [...value, option.value],
    )
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      {searchable ? <OptionSearch value={query} onChange={setQuery} /> : null}
      <div role="listbox" aria-multiselectable="true" className="flex max-h-64 min-w-0 flex-col overflow-y-auto">
        <OptionList
          options={matched}
          isSelected={(option) => value.includes(option.value)}
          onPick={toggle}
          emptyText={t('no_match')}
        />
      </div>
      <div className="flex items-center justify-between border-t border-border pt-1.5">
        <span className="px-2 text-xs text-muted-foreground">
          {t('selected_count', { count: value.length })}
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={value.length === 0}
            onClick={() => { onChange([]) }}
          >
            {t('clear')}
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={close}>{t('done')}</Button>
        </div>
      </div>
    </div>
  )
}

export type FilterSortDirection = 'asc' | 'desc'

/** 排序规则：字段 + 方向；`undefined` 表示沿用数据源顺序 */
export interface FilterSortValue<T extends string = string> {
  key: T
  direction: FilterSortDirection
}

export interface SortFilterEditorProps<T extends string> {
  options: readonly FilterSelectOption<T>[]
  value: FilterSortValue<T> | undefined
  onChange(value: FilterSortValue<T> | undefined): void
  close(): void
  defaultDirection?: FilterSortDirection
}

/** 排序筛选编辑器：选字段即收起，方向切换留在浮层里便于反复比较 */
export function SortFilterEditor<T extends string>(props: SortFilterEditorProps<T>): ReactElement {
  const { options, value, onChange, close, defaultDirection = 'asc' } = props
  const t = useTranslate(filterBarMessages)
  const direction = value?.direction ?? defaultDirection

  const pickDirection = (next: FilterSortDirection): void => {
    const key = value?.key ?? options[0]?.value
    if (key === undefined) return
    onChange({ key, direction: next })
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <div role="listbox" className="flex max-h-64 min-w-0 flex-col overflow-y-auto">
        <OptionList
          options={options}
          isSelected={(option) => option.value === value?.key}
          onPick={(option) => {
            onChange({ key: option.value, direction })
            close()
          }}
          emptyText={t('no_sortable_fields')}
        />
      </div>
      <div className="flex items-center justify-between border-t border-border pt-1.5">
        <span className="px-2 text-xs text-muted-foreground">{t('direction')}</span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={direction === 'asc' ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={direction === 'asc'}
            onClick={() => { pickDirection('asc') }}
          >
            {t('ascending')}
          </Button>
          <Button
            type="button"
            variant={direction === 'desc' ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={direction === 'desc'}
            onClick={() => { pickDirection('desc') }}
          >
            {t('descending')}
          </Button>
        </div>
      </div>
    </div>
  )
}

export interface SwitchFilterEditorProps {
  checked: boolean
  label: string
  onChange(checked: boolean): void
}

/** 开关筛选编辑器：切换只更新状态，浮层留给用户点外部或 Esc 收起 */
export function SwitchFilterEditor(props: SwitchFilterEditorProps): ReactElement {
  const { checked, label, onChange } = props
  return (
    <div className="flex min-w-56 items-center justify-between gap-6 px-1 py-0.5">
      <span className="text-sm">{label}</span>
      <Switch
        checked={checked}
        aria-label={label}
        onCheckedChange={onChange}
      />
    </div>
  )
}
