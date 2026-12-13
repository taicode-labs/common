import type { ConfigPath } from './types.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 配置值按 JSON 语义克隆；无法序列化的值保持原引用，避免静默丢失。 */
export function cloneConfigValue<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

/** 安全读取嵌套配置字段；路径中任意一层不是对象时返回 undefined。 */
export function readConfigPath(source: unknown, path: ConfigPath): unknown {
  let current: unknown = source
  for (const key of path) {
    if (!isRecord(current)) return undefined
    current = current[key]
  }
  return current
}

/**
 * 写入嵌套配置字段。
 *
 * 会原地修改传入对象；`useConfigEditor.setPath` 会先克隆，调用方不需要自己再克隆。
 */
export function writeConfigPath<T extends Record<string, unknown>>(
  target: T,
  path: ConfigPath,
  value: unknown,
): T {
  if (path.length === 0) return target

  let current: Record<string, unknown> = target
  path.forEach((key, index) => {
    if (index === path.length - 1) {
      current[key] = value
      return
    }
    const next = current[key]
    if (!isRecord(next)) current[key] = {}
    current = current[key] as Record<string, unknown>
  })
  return target
}

/** 配置对象约定用 `enabled` 表达启停；没有布尔值时返回 null。 */
export function getConfigEnabled(value: unknown): boolean | null {
  if (!isRecord(value)) return null
  return typeof value.enabled === 'boolean' ? value.enabled : null
}

export function formatConfigValue(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function parseConfigValue(text: string): unknown {
  return JSON.parse(text) as unknown
}
