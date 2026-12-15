function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value)
}

/** 固定小数位的数字展示，空值统一显示为 `-` */
export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (isMissing(value)) return '-'
  return value.toFixed(digits)
}

/** 将 0–1 的比例格式化为百分比 */
export function formatPercent(value: number | null | undefined): string {
  if (isMissing(value)) return '-'
  return `${(value * 100).toFixed(1)}%`
}

/** 二进制字节单位展示 */
export function formatBytes(value: number | null | undefined): string {
  if (isMissing(value) || value <= 0) return '-'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 ** 2) {
    return `${(value / 1024).toFixed(value >= 10 * 1024 ? 0 : 1)} KB`
  }
  if (value < 1024 ** 3) {
    return `${(value / 1024 ** 2).toFixed(1)} MB`
  }
  return `${(value / 1024 ** 3).toFixed(1)} GB`
}

/** 延迟等毫秒指标的紧凑展示：超过 1 秒后改用秒 */
export function formatMs(value: number | null | undefined): string {
  if (isMissing(value)) return '-'
  if (value >= 1000) return `${(value / 1000).toFixed(2)}s`
  return `${Math.round(value)}ms`
}

/** 任务耗时展示：支持毫秒、秒和分钟 */
export function formatDuration(value: number | null | undefined): string {
  if (isMissing(value)) return '-'
  if (value < 1000) return `${Math.round(value)}ms`
  if (value < 60_000) return `${(value / 1000).toFixed(1)}s`
  const minutes = Math.floor(value / 60_000)
  const seconds = Math.round((value % 60_000) / 1000)
  return `${minutes}m ${seconds}s`
}
