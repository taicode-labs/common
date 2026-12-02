import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { zhCN } from 'react-day-picker/locale'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { Button } from '../../ui/button.js'
import { Calendar } from '../../ui/calendar.js'
import { Input } from '../../ui/input.js'
import { createFuzzySearch } from '../../utils/fuzzy/index.js'
import { useDebouncedCallback } from '../../hooks/use-debounced-callback/index.js'
import { Switch } from '../../ui/switch.js'
import { clampDateRange, lastNaturalDays } from '../../utils/date-range/index.js'
import { useTranslate } from '../../core/use-translate.js'

const messages = {
  'zh-CN': { last_7_days: '最近 7 天', last_30_days: '最近 30 天' },
  'en-US': { last_7_days: 'Last 7 days', last_30_days: 'Last 30 days' },
}

import type { ReactElement, ReactNode } from 'react'
import type { Locale } from 'react-day-picker'

/** 下拉筛选项；`value` 交给业务状态持有，组件只负责显示与回调 */
export interface SelectOption<T extends string = string> {
  value: T
  label: string
  /** chip 上使用的短摘要；缺省时回退到 label，适合名称长、Key 短的业务引用 */
  summary?: string
}

/** 日期范围。与 react-day-picker 的 `DateRange` 结构一致，便于直接传入 Calendar */
export interface DateRangeValue {
  from: Date | undefined
  to?: Date | undefined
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
  const { value, onChange, close, placeholder = '输入关键词', debounceMs } = props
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
      placeholder={placeholder}
      aria-label={placeholder}
      className="h-8 w-60"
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
  const { value, onChange, close, locale = zhCN } = props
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

function useWideViewport(query: string): boolean {
  const [matches, setMatches] = useState(() => (
    typeof window === 'undefined' || typeof window.matchMedia !== 'function'
      ? false
      : window.matchMedia(query).matches
  ))

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(query)
    const update = (): void => { setMatches(media.matches) }
    update()
    media.addEventListener('change', update)
    return () => { media.removeEventListener('change', update) }
  }, [query])

  return matches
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
}

/**
 * 日期范围筛选编辑器：选满起止两天后收起；窄屏只排一个月，避免被浮层挤扁。
 * 只处理自然日，不提供时分秒选择。
 */
export function DateRangeFilterEditor(props: DateRangeFilterEditorProps): ReactElement {
  const { value, onChange, close, locale = zhCN, maxDays, disableFuture = false } = props
  const wide = useWideViewport('(min-width: 1100px)')
  const t = useTranslate(messages)

  const applyPreset = (days: number) => {
    const range = clampDateRange(lastNaturalDays(days), { maxDays })
    onChange(range)
    close()
  }

  return (
    <div className="space-y-2 p-1">
      <div className="flex items-center gap-1">
        <Button type="button" variant="outline" size="xs" onClick={() => applyPreset(7)}>
          {t('last_7_days')}
        </Button>
        <Button type="button" variant="outline" size="xs" onClick={() => applyPreset(30)}>
          {t('last_30_days')}
        </Button>
      </div>
      <Calendar
        autoFocus
        mode="range"
        min={1}
        max={maxDays}
        numberOfMonths={wide ? 2 : 1}
        locale={locale}
        selected={value}
        disabled={disableFuture ? { after: new Date() } : undefined}
        onSelect={(range) => {
          onChange(range)
          if (range?.from !== undefined && range.to !== undefined) close()
        }}
      />
    </div>
  )
}

export interface SelectFilterEditorProps<T extends string> {
  options: readonly SelectOption<T>[]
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
  return (
    <Input
      autoFocus
      value={props.value}
      placeholder="搜索选项"
      aria-label="搜索选项"
      className="h-8"
      onChange={(event) => { props.onChange(event.target.value) }}
    />
  )
}

function matchOptions<T extends string>(options: readonly SelectOption<T>[], query: string): readonly SelectOption<T>[] {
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
        'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground',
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
      <span className="truncate">{props.children}</span>
    </button>
  )
}

interface OptionListProps<T extends string> {
  options: readonly SelectOption<T>[]
  isSelected(option: SelectOption<T>): boolean
  onPick(option: SelectOption<T>): void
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
  const [query, setQuery] = useState('')
  const matched = matchOptions(options, query)

  return (
    <div className="flex w-60 flex-col gap-1.5">
      {searchable ? <OptionSearch value={query} onChange={setQuery} /> : null}
      <div role="listbox" className="flex max-h-64 flex-col overflow-y-auto">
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
          emptyText="没有匹配项"
        />
      </div>
    </div>
  )
}

export interface MultiSelectFilterEditorProps<T extends string> {
  options: readonly SelectOption<T>[]
  value: readonly T[]
  onChange(value: readonly T[]): void
  close(): void
  searchable?: boolean
}

/** 多选筛选编辑器：点选不收起，可在浮层内继续挑选、搜索和清空 */
export function MultiSelectFilterEditor<T extends string>(props: MultiSelectFilterEditorProps<T>): ReactElement {
  const { options, value, onChange, close, searchable = false } = props
  const [query, setQuery] = useState('')
  const matched = matchOptions(options, query)

  const toggle = (option: SelectOption<T>): void => {
    onChange(
      value.includes(option.value)
        ? value.filter((item) => item !== option.value)
        : [...value, option.value],
    )
  }

  return (
    <div className="flex w-60 flex-col gap-1.5">
      {searchable ? <OptionSearch value={query} onChange={setQuery} /> : null}
      <div role="listbox" aria-multiselectable="true" className="flex max-h-64 flex-col overflow-y-auto">
        <OptionList
          options={matched}
          isSelected={(option) => value.includes(option.value)}
          onPick={toggle}
          emptyText="没有匹配项"
        />
      </div>
      <div className="flex items-center justify-between border-t border-border pt-1.5">
        <span className="px-2 text-xs text-muted-foreground">已选 {value.length} 项</span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={value.length === 0}
            onClick={() => { onChange([]) }}
          >
            清空
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={close}>完成</Button>
        </div>
      </div>
    </div>
  )
}

export type SortDirection = 'asc' | 'desc'

/** 排序规则：字段 + 方向；`undefined` 表示沿用数据源顺序 */
export interface SortValue<T extends string = string> {
  key: T
  direction: SortDirection
}

export interface SortFilterEditorProps<T extends string> {
  options: readonly SelectOption<T>[]
  value: SortValue<T> | undefined
  onChange(value: SortValue<T> | undefined): void
  close(): void
  defaultDirection?: SortDirection
}

/** 排序筛选编辑器：选字段即收起，方向切换留在浮层里便于反复比较 */
export function SortFilterEditor<T extends string>(props: SortFilterEditorProps<T>): ReactElement {
  const { options, value, onChange, close, defaultDirection = 'asc' } = props
  const direction = value?.direction ?? defaultDirection

  const pickDirection = (next: SortDirection): void => {
    const key = value?.key ?? options[0]?.value
    if (key === undefined) return
    onChange({ key, direction: next })
  }

  return (
    <div className="flex w-60 flex-col gap-1.5">
      <div role="listbox" className="flex max-h-64 flex-col overflow-y-auto">
        <OptionList
          options={options}
          isSelected={(option) => option.value === value?.key}
          onPick={(option) => {
            onChange({ key: option.value, direction })
            close()
          }}
          emptyText="没有可排序字段"
        />
      </div>
      <div className="flex items-center justify-between border-t border-border pt-1.5">
        <span className="px-2 text-xs text-muted-foreground">方向</span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={direction === 'asc' ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={direction === 'asc'}
            onClick={() => { pickDirection('asc') }}
          >
            升序
          </Button>
          <Button
            type="button"
            variant={direction === 'desc' ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={direction === 'desc'}
            onClick={() => { pickDirection('desc') }}
          >
            降序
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
