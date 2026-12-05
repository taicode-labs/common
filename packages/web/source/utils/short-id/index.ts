/**
 * 把 UUID / 长 ID 压成固定宽度的可读形式。
 *
 * 列表里保留首尾是最实用的折中：既能区分记录，也不会把列撑破。
 * 完整值仍应通过 tooltip 或复制动作提供，不能丢掉可追溯性。
 */
export function toShortId(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 1) return value
  return `${value.slice(0, head)}…${value.slice(-tail)}`
}
