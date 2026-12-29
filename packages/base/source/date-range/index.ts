export interface DateRange {
  readonly from: Date
  readonly to: Date
}

export interface DateRangeLimits {
  /** 最大自然日跨度，默认 30 天 */
  readonly maxDays?: number
  /** 上限日期，默认今天 */
  readonly now?: Date
}

export const DEFAULT_MAX_RANGE_DAYS = 30

export function getStartOfDay(value: Date): Date {
  const next = new Date(value)
  next.setHours(0, 0, 0, 0)
  return next
}

export function getEndOfDay(value: Date): Date {
  const next = new Date(value)
  next.setHours(23, 59, 59, 999)
  return next
}

/** 最近 n 个自然日（含今天） */
export function getLastNaturalDaysRange(days: number, now: Date = new Date()): DateRange {
  const to = getStartOfDay(now)
  const from = new Date(to)
  from.setDate(from.getDate() - Math.max(0, days - 1))
  return { from, to }
}

/** 把范围裁剪到最大跨度内，并去掉时分秒 */
export function clampDateRange(range: DateRange, limits: DateRangeLimits = {}): DateRange {
  const maxDays = limits.maxDays ?? DEFAULT_MAX_RANGE_DAYS
  const now = limits.now ?? new Date()
  const today = getStartOfDay(now)

  let from = getStartOfDay(range.from)
  let to = getStartOfDay(range.to)
  if (from.getTime() > to.getTime()) [from, to] = [to, from]
  if (to.getTime() > today.getTime()) to = today

  const maxFrom = new Date(to)
  maxFrom.setDate(maxFrom.getDate() - Math.max(0, maxDays - 1))
  if (from.getTime() < maxFrom.getTime()) from = maxFrom

  return { from, to }
}
