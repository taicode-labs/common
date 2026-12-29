import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { XIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'
import { Calendar } from '../../ui/calendar.js'
import { Input } from '../../ui/input.js'
import { clampDateRange, getEndOfDay, getLastNaturalDaysRange, getStartOfDay } from '@taicode/common-base/date-range'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import {
  formatDateRangeSummary,
  formatTime,
  isEmptyDateRange,
  isCompleteDateRange,
  maxSelectableDay,
  mergeDateAndTime,
  mergeSelectedDay,
  sameCalendarDay,
} from './utils.js'
import { useDayPickerLocale } from './use-day-picker-locale.js'

import type { ReactElement, RefObject } from 'react'
import type { DateRange, Locale } from 'react-day-picker'
import type { DateRangePreset, DateRangeValue } from './utils.js'

const messages = {
  'zh-CN': {
    today: '今天',
    last_7_days: '最近 7 天',
    last_30_days: '最近 30 天',
    this_month: '本月',
    last_month: '上月',
    presets: '快捷选择',
    clear: '清空',
    cancel: '取消',
    apply: '应用',
    empty: '选择一个日期范围',
    from: '起始',
    to: '截至',
    open_start: '立即开始',
    open_end: '长期有效',
    start_time: '开始时间',
    end_time: '结束时间',
    clear_start: '清除开始时间',
    clear_end: '清除结束时间',
  },
  'en-US': {
    today: 'Today',
    last_7_days: 'Last 7 days',
    last_30_days: 'Last 30 days',
    this_month: 'This month',
    last_month: 'Last month',
    presets: 'Quick ranges',
    clear: 'Clear',
    cancel: 'Cancel',
    apply: 'Apply',
    empty: 'Select a date range',
    from: 'From',
    to: 'To',
    open_start: 'Starts immediately',
    open_end: 'No end date',
    start_time: 'Start time',
    end_time: 'End time',
    clear_start: 'Clear start date',
    clear_end: 'Clear end date',
  },
}

function useContainerWidth(): readonly [RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const node = ref.current
    if (node === null) return

    const update = (): void => { setWidth(node.clientWidth) }
    update()
    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => { observer.disconnect() }
  }, [])

  return [ref, width] as const
}

export interface DateRangePickerProps {
  value: DateRangeValue | undefined
  onChange(value: DateRangeValue | undefined): void
  /** 选中完整范围、点「应用」或清空后触发；用于关闭外层 Popover。 */
  onClose?(): void
  locale?: Locale
  /** 单次可选的最大自然日跨度 */
  maxDays?: number
  disableFuture?: boolean
  /** 传 false 隐藏预设，或传业务自己的预设列表 */
  presets?: readonly DateRangePreset[] | false
  /** 启用分钟级时间选择；默认只选择自然日 */
  withTime?: boolean
  /** 选满起止日期后立即提交；需要继续设置时间时应关闭 */
  closeOnComplete?: boolean
  className?: string
}

/**
 * 日期范围选择器。
 *
 * 公共组件只维护草稿，只有确认、选择预设或选满完整范围后才会把值交给业务层，
 * 因此不会因为用户只点了第一个日期就触发一次接口请求。
 */
export function DateRangePicker(props: DateRangePickerProps): ReactElement {
  const {
    value,
    onChange,
    onClose,
    locale: requestedLocale,
    maxDays,
    disableFuture = false,
    presets,
    withTime = false,
    closeOnComplete = true,
    className,
  } = props
  const t = useTranslate(messages)
  const locale = useDayPickerLocale(requestedLocale)
  const [containerRef, containerWidth] = useContainerWidth()
  const [draft, setDraft] = useState<DateRangeValue | undefined>(value)

  const valueKey = `${value?.from?.getTime() ?? ''}:${value?.to?.getTime() ?? ''}`
  useEffect(() => {
    // 外部条件（chip 重置、刷新、联动筛选）改动时，草稿要跟着回到最新值。
    setDraft(value)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只按时间戳判断是否真的变化
  }, [valueKey])

  // 双月大约需要 2×7 个 32px 单元格 + 间距；低于这个宽度只排一个月，避免挤压
  const monthCount = containerWidth >= 500 ? 2 : 1

  /**
   * 日历默认展示选中范围所在的月份，而不是「今天」。
   * 不能选未来日期时，双月视图还要向左让一格，避免右侧挂着一个整月禁用。
   */
  const defaultMonth = useMemo(() => {
    const anchor = value?.from ?? value?.to ?? new Date()
    const month = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
    if (!disableFuture || monthCount < 2) return month

    const now = new Date()
    const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    if (month.getTime() >= currentMonth.getTime()) {
      return new Date(month.getFullYear(), month.getMonth() - 1, 1)
    }
    return month
  }, [valueKey, disableFuture, monthCount])

  const defaultPresets: readonly DateRangePreset[] = [
    { days: 1, label: t('today') },
    { days: 7, label: t('last_7_days') },
    { days: 30, label: t('last_30_days') },
    { month: 0, label: t('this_month') },
    { month: -1, label: t('last_month') },
  ]
  const visiblePresets = (presets === false ? [] : presets ?? defaultPresets)
    .filter(preset => preset.month !== undefined
      || maxDays === undefined
      || preset.days === undefined
      || preset.days <= maxDays)
  const summary = formatDateRangeSummary(draft, {
    locale,
    withTime,
    emptyLabel: t('empty'),
    fromLabel: t('from'),
    toLabel: t('to'),
    openStartLabel: t('open_start'),
    openEndLabel: t('open_end'),
  })

  const commit = (next: DateRangeValue | undefined): void => {
    onChange(next)
    onClose?.()
  }

  const resolvePresetRange = (preset: DateRangePreset): { from: Date; to: Date } => {
    if (preset.month !== undefined) {
      const now = new Date()
      const first = new Date(now.getFullYear(), now.getMonth() + preset.month, 1)
      const last = new Date(now.getFullYear(), now.getMonth() + preset.month + 1, 0)
      return { from: getStartOfDay(first), to: getEndOfDay(last) }
    }
    return getLastNaturalDaysRange(preset.days ?? 7)
  }

  const normalizePresetRange = (preset: DateRangePreset): { from: Date; to: Date } => {
    const raw = resolvePresetRange(preset)
    return maxDays !== undefined
      ? clampDateRange(raw, { maxDays, ...(disableFuture ? { now: new Date() } : {}) })
      : disableFuture
        ? { from: raw.from, to: new Date(Math.min(raw.to.getTime(), getEndOfDay(new Date()).getTime())) }
        : raw
  }

  const applyPreset = (preset: DateRangePreset): void => {
    const range = normalizePresetRange(preset)
    commit({ from: range.from, to: range.to })
  }

  const isPresetActive = (preset: DateRangePreset): boolean => {
    if (draft?.from === undefined || draft.to === undefined) return false
    const range = normalizePresetRange(preset)
    return sameCalendarDay(draft.from, range.from) && sameCalendarDay(draft.to, range.to)
  }

  const handleCalendarSelect = (range: DateRange | undefined): void => {
    if (range?.from === undefined) {
      setDraft(undefined)
      return
    }

    const next: DateRangeValue = {
      from: withTime
        ? mergeSelectedDay(range.from, draft?.from, '00:00')
        : range.from,
      to: range.to === undefined
        ? undefined
        : withTime
          ? mergeSelectedDay(range.to, draft?.to, '23:59')
          : range.to,
    }
    setDraft(next)

    if (closeOnComplete && isCompleteDateRange(next)) commit(next)
  }

  const setTime = (edge: 'from' | 'to', time: string): void => {
    const date = draft?.[edge]
    if (date === undefined) return
    setDraft({
      from: edge === 'from' ? mergeDateAndTime(date, time) : draft?.from,
      ...(edge === 'to'
        ? { to: mergeDateAndTime(date, time) }
        : { to: draft?.to }),
    })
  }

  const clearEdge = (edge: 'from' | 'to'): void => {
    setDraft({
      from: edge === 'from' ? undefined : draft?.from,
      ...(edge === 'to' ? {} : { to: draft?.to }),
    })
  }

  return (
    <div
      ref={containerRef}
      data-slot="date-range-picker"
      className={mergeClassNames(
        'flex w-full flex-col p-3',
        className,
      )}
    >
      <div className="flex min-h-0">
        {visiblePresets.length === 0 ? null : (
          <nav
            aria-label={t('presets')}
            className="flex w-28 shrink-0 flex-col gap-0.5 border-r border-border pr-2 pt-0"
          >
            {visiblePresets.map(preset => {
              const active = isPresetActive(preset)
              return (
                <button
                  key={`${preset.days ?? `m${preset.month}`}:${preset.label}`}
                  type="button"
                  className={mergeClassNames(
                    'flex h-8 items-center rounded-(--radius-ui-sm) px-2 text-left text-ui-sm transition-colors',
                    active
                      ? 'bg-(--cf-surface-recessed) font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-(--cf-surface-hover) hover:text-foreground',
                  )}
                  onClick={() => { applyPreset(preset) }}
                >
                  {preset.label}
                </button>
              )
            })}
          </nav>
        )}

        <div className="min-w-0 flex-1 pl-3">
          <Calendar
            autoFocus
            key={defaultMonth.getTime()}
            defaultMonth={defaultMonth}
            mode="range"
            // 已有完整范围时，下一次点击应从新的起点重新选择，避免一次点击就把范围拉长并触发查询
            resetOnSelect
            min={withTime ? 0 : 1}
            {...(maxDays === undefined ? {} : { max: maxDays })}
            numberOfMonths={monthCount}
            locale={locale}
            selected={draft}
            disabled={disableFuture
              ? { after: maxSelectableDay(true) as Date }
              : undefined}
            onSelect={handleCalendarSelect}
            classNames={{
              months: monthCount >= 2
                ? 'rdp-months relative flex flex-row gap-x-5'
                : 'rdp-months relative flex flex-col gap-y-4',
            }}
            className="mx-auto bg-transparent p-0"
          />

          {withTime ? (
            <div className="mt-3 grid gap-2 border-t border-border/60 pt-3 sm:grid-cols-2">
              <label className="grid gap-1.5">
                <span className="text-ui-2xs font-medium text-muted-foreground">{t('start_time')}</span>
                <span className="flex items-center gap-1.5">
                  <Input
                    type="time"
                    value={draft?.from === undefined ? '' : formatTime(draft.from)}
                    disabled={draft?.from === undefined}
                    aria-label={t('start_time')}
                    className="h-8 min-w-0 flex-1 tabular-nums"
                    onChange={(event) => { setTime('from', event.target.value) }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={draft?.from === undefined}
                    aria-label={t('clear_start')}
                    onClick={() => { clearEdge('from') }}
                  >
                    <XIcon />
                  </Button>
                </span>
              </label>
              <label className="grid gap-1.5">
                <span className="text-ui-2xs font-medium text-muted-foreground">{t('end_time')}</span>
                <span className="flex items-center gap-1.5">
                  <Input
                    type="time"
                    value={draft?.to === undefined ? '' : formatTime(draft.to)}
                    disabled={draft?.to === undefined}
                    aria-label={t('end_time')}
                    className="h-8 min-w-0 flex-1 tabular-nums"
                    onChange={(event) => { setTime('to', event.target.value) }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={draft?.to === undefined}
                    aria-label={t('clear_end')}
                    onClick={() => { clearEdge('to') }}
                  >
                    <XIcon />
                  </Button>
                </span>
              </label>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 truncate text-ui-xs text-muted-foreground" title={summary}>
          {summary}
        </p>
        <div className="flex shrink-0 items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isEmptyDateRange(draft)}
            onClick={() => { commit(undefined) }}
          >
            {t('clear')}
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={isEmptyDateRange(draft)}
            onClick={() => { commit(draft) }}
          >
            {t('apply')}
          </Button>
        </div>
      </div>
    </div>
  )
}
