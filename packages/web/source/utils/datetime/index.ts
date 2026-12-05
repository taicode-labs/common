export type DateTimeInput = string | number | Date

function toDate(value: DateTimeInput): Date | null {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export interface DateTimeFormatOptions {
  readonly locale?: string
  readonly timeZone?: string
}

/** 统一日期时间展示：本地化、可传 locale / timeZone，避免各页面手写 toLocaleString */
export function formatDateTime(value: DateTimeInput | null | undefined, options: DateTimeFormatOptions = {}): string {
  if (value === null || value === undefined || value === '') return '-'
  const date = toDate(value)
  if (date === null) return '-'
  return new Intl.DateTimeFormat(options.locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: options.timeZone,
  }).format(date)
}

/** 只展示自然日，适合筛选条件、生日、账期 */
export function formatDate(value: DateTimeInput | null | undefined, options: DateTimeFormatOptions = {}): string {
  if (value === null || value === undefined || value === '') return '-'
  const date = toDate(value)
  if (date === null) return '-'
  return new Intl.DateTimeFormat(options.locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: options.timeZone,
  }).format(date)
}

/** 相对时间：刚刚 / 3 分钟前 / 2 天前；超过 30 天回退到日期 */
export function formatRelativeTime(value: DateTimeInput | null | undefined, options: DateTimeFormatOptions = {}): string {
  if (value === null || value === undefined || value === '') return '-'
  const date = toDate(value)
  if (date === null) return '-'

  const diffMs = date.getTime() - Date.now()
  const abs = Math.abs(diffMs)
  const formatter = new Intl.RelativeTimeFormat(options.locale, { numeric: 'auto' })

  if (abs < 60_000) return formatter.format(0, 'second')
  if (abs < 3_600_000) return formatter.format(Math.round(diffMs / 60_000), 'minute')
  if (abs < 86_400_000) return formatter.format(Math.round(diffMs / 3_600_000), 'hour')
  if (abs < 30 * 86_400_000) return formatter.format(Math.round(diffMs / 86_400_000), 'day')
  return formatDate(date, options)
}
