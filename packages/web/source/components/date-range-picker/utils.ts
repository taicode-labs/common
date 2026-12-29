import { getEndOfDay, getStartOfDay } from '@taicode/common-base/date-range'

import type { Locale } from 'react-day-picker'

export interface DateRangeValue {
  from: Date | undefined
  to?: Date | undefined
}

export interface DateRangePreset {
  /** 预设覆盖的自然日数，含今天；与 `month` 二选一 */
  readonly days?: number
  /** 相对当前月的月份偏移：`0` 本月，`-1` 上月 */
  readonly month?: number
  readonly label: string
}

export function isEmptyDateRange(value: DateRangeValue | undefined): boolean {
  return value === undefined || (value.from === undefined && value.to === undefined)
}

export function isCompleteDateRange(value: DateRangeValue | undefined): value is Required<DateRangeValue> {
  return value?.from !== undefined && value.to !== undefined
}

export function sameCalendarDay(left: Date | undefined, right: Date | undefined): boolean {
  if (left === undefined || right === undefined) return false
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
}

export function formatTime(value: Date): string {
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`
}

export function mergeDateAndTime(date: Date, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number)
  const next = new Date(date)
  next.setHours(
    Number.isFinite(hours) ? Math.min(23, Math.max(0, hours)) : 0,
    Number.isFinite(minutes) ? Math.min(59, Math.max(0, minutes)) : 0,
    0,
    0,
  )
  return next
}

/** 保留用户已选时间；只有换到另一天时才使用该端点的默认时刻。 */
export function mergeSelectedDay(nextDay: Date, previous: Date | undefined, defaultTime: string): Date {
  const time = previous !== undefined && sameCalendarDay(nextDay, previous)
    ? formatTime(previous)
    : defaultTime
  return mergeDateAndTime(nextDay, time)
}

export function formatPickerDate(value: Date, locale?: Locale, withTime = false): string {
  return new Intl.DateTimeFormat(locale?.code, withTime
    ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
    : { year: 'numeric', month: '2-digit', day: '2-digit' }
  ).format(value)
}

export interface DateRangeSummaryOptions {
  readonly locale?: Locale
  readonly withTime?: boolean
  readonly emptyLabel: string
  readonly fromLabel: string
  readonly toLabel: string
  readonly openStartLabel: string
  readonly openEndLabel: string
}

export function formatDateRangeSummary(value: DateRangeValue | undefined, options: DateRangeSummaryOptions): string {
  if (isEmptyDateRange(value)) return options.emptyLabel

  const from = value?.from !== undefined
    ? formatPickerDate(value.from, options.locale, options.withTime)
    : options.openStartLabel
  const to = value?.to !== undefined
    ? formatPickerDate(value.to, options.locale, options.withTime)
    : options.openEndLabel
  return `${options.fromLabel} ${from} → ${options.toLabel} ${to}`
}

export function countDateRangeDays(value: DateRangeValue | undefined): number | undefined {
  if (value?.from === undefined || value.to === undefined) return undefined
  return Math.round(
    (getStartOfDay(value.to).getTime() - getStartOfDay(value.from).getTime()) / 86_400_000,
  ) + 1
}

export function maxSelectableDay(disableFuture: boolean): Date | undefined {
  return disableFuture ? getEndOfDay(new Date()) : undefined
}
