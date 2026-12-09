import type { SetupIssue } from './index.js'

/**
 * Setup 表单清单（manifest）。
 *
 * 由服务的 setup 接口返回，common 的 `SetupPage` 据此渲染整个页面。
 * 刻意只支持一小撮字段类型与校验规则：没有表达式、没有条件显隐、没有远程联动。
 * 需要特殊交互的服务（例如对象存储探针）继续直接用 `SetupTemplate` 手写。
 *
 * 文案采用「key + 默认文案」双写：有 i18n 时按 key 翻译，没有时回退默认值。
 */

export type SetupFieldKind =
  | 'text'
  | 'url'
  | 'password'
  | 'number'
  | 'textarea'
  | 'switch'
  | 'select'

export interface SetupFieldRule {
  readonly required?: boolean
  readonly minLength?: number
  readonly maxLength?: number
  /** 正则源码；由前端 `new RegExp(pattern)` 使用 */
  readonly pattern?: string
  readonly min?: number
  readonly max?: number
  /** 必须与另一路径的值相同，例如确认密码 */
  readonly sameAs?: string[]
  /** 必须是 http(s) 绝对地址 */
  readonly url?: boolean
}

export interface SetupFieldOption {
  readonly value: string
  readonly label: string
  readonly labelKey?: string
}

export interface SetupField {
  /** 在提交载荷中的路径，例如 `['account','public','serviceUrl']` */
  readonly path: string[]
  readonly kind: SetupFieldKind
  readonly label: string
  readonly labelKey?: string
  readonly description?: string
  readonly descriptionKey?: string
  readonly placeholder?: string
  readonly placeholderKey?: string
  readonly rule?: SetupFieldRule
  readonly options?: SetupFieldOption[]
  readonly defaultValue?: unknown
}

export interface SetupSection {
  /** 与 issue.path[0] 对应，用于把服务端问题归到分区 */
  readonly key: string
  readonly title: string
  readonly titleKey?: string
  readonly description?: string
  readonly descriptionKey?: string
  readonly fields: SetupField[]
}

export interface SetupManifest {
  readonly version: number
  readonly title: string
  readonly titleKey?: string
  readonly description?: string
  readonly descriptionKey?: string
  readonly badge?: string
  readonly badgeKey?: string
  readonly submitLabel?: string
  readonly submitLabelKey?: string
  readonly sections: SetupSection[]
  /** 页面初始值（不含密钥）；字段级 `defaultValue` 优先级更高 */
  readonly values?: Record<string, unknown>
  /** 提交成功后的跳转地址，由调用方决定是否使用 */
  readonly successRedirect?: string
}

export function readSetupPath(source: unknown, path: readonly string[]): unknown {
  let current: unknown = source
  for (const key of path) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

/** 深拷贝后按路径写入，返回新对象（不修改入参） */
export function writeSetupPath(source: Readonly<Record<string, unknown>>, path: readonly string[], value: unknown): Record<string, unknown> {
  const root = cloneSetupValues(source) as Record<string, unknown>
  let current: Record<string, unknown> = root

  path.forEach((key, index) => {
    if (index === path.length - 1) {
      current[key] = value
      return
    }

    const next = current[key]
    if (next === null || typeof next !== 'object' || Array.isArray(next)) {
      current[key] = {}
    }
    current = current[key] as Record<string, unknown>
  })

  return root
}

export function cloneSetupValues<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * 由 manifest 生成初始值。
 *
 * `manifest.values` 提供整块默认值，字段 `defaultValue` 覆盖单个字段；
 * 两者都没有时按控件类型给空值，保证受控输入不会出现 undefined。
 */
export function buildSetupDefaultValues(manifest: SetupManifest): Record<string, unknown> {
  let values = cloneSetupValues(manifest.values ?? {}) as Record<string, unknown>

  for (const section of manifest.sections) {
    for (const field of section.fields) {
      if (readSetupPath(values, field.path) !== undefined) continue
      values = writeSetupPath(values, field.path, field.defaultValue ?? emptyValue(field.kind))
    }
  }

  return values
}

function emptyValue(kind: SetupFieldKind): unknown {
  return kind === 'switch' ? false : ''
}

/**
 * 本地校验：只做 manifest 声明过的规则，得到与服端同形状的 issue。
 * 这是即时反馈，不是安全边界；服务端仍会用自己的 zod schema 再校验一次。
 */
export function validateSetupManifest(manifest: SetupManifest, values: Readonly<Record<string, unknown>>): SetupIssue[] {
  const issues: SetupIssue[] = []

  for (const section of manifest.sections) {
    for (const field of section.fields) {
      const value = readSetupPath(values, field.path)
      const rule = field.rule
      if (rule === undefined) continue

      const empty = isEmptyValue(value)
      if (rule.required === true && empty) {
        issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_REQUIRED' })
        continue
      }
      if (empty) continue

      if (field.kind === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_NUMBER_INVALID' })
          continue
        }
        if (rule.min !== undefined && value < rule.min) {
          issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_MIN', params: { min: rule.min } })
        }
        if (rule.max !== undefined && value > rule.max) {
          issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_MAX', params: { max: rule.max } })
        }
        continue
      }

      if (typeof value !== 'string') continue

      if (rule.minLength !== undefined && value.length < rule.minLength) {
        issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_TOO_SHORT', params: { min: rule.minLength } })
      }
      if (rule.maxLength !== undefined && value.length > rule.maxLength) {
        issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_TOO_LONG', params: { max: rule.maxLength } })
      }
      if (rule.pattern !== undefined && !new RegExp(rule.pattern).test(value)) {
        issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_PATTERN' })
      }
      if (rule.url === true && !isHttpUrl(value)) {
        issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_URL_INVALID' })
      }
      if (rule.sameAs !== undefined && value !== readSetupPath(values, rule.sameAs)) {
        issues.push({ path: [...field.path], severity: 'error', code: 'FIELD_MISMATCH' })
      }
    }
  }

  return issues
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}
