/**
 * Setup / 系统配置检查的跨端契约。
 *
 * 这里只放**类型和纯函数**：web 端用它们渲染字段级问题与提交闸门，
 * server 端用它们产出结果。zod 校验形状在 `@taicode/common-server/schema`，
 * 并通过 `satisfies z.ZodType<...>` 与这里锁在一起，避免前后端契约漂移。
 *
 * 判定规则只有一条：`issues` 里存在 `severity === 'error'` 时 `canSubmit` 必须为 false。
 * 是否阻断由服务端计算，前端只读，不自行推断。
 */

/** 检查场景：首次初始化与后续保存复用同一套检查逻辑，鉴权差异留在路由层 */
export type SetupCheckMode = 'initialize' | 'update'

/**
 * 问题级别：
 * - `error`：阻断提交；
 * - `warning`：提示但不阻断；
 * - `info`：补充说明，不展示在提交区。
 */
export type SetupIssueSeverity = 'error' | 'warning' | 'info'

/** 问题定位路径，与配置值结构一一对应，例如 `['account', 'private', 'secretKey']` */
export type SetupIssuePathSegment = string | number

export interface SetupIssue {
  /** 精确到字段的路径，前端据此聚焦与 setError */
  readonly path: SetupIssuePathSegment[]
  readonly severity: SetupIssueSeverity
  /** 稳定错误码，供前端翻译与程序判断；同一语义不要换码 */
  readonly code: string
  /** 文案插值参数，例如 `{ host: 'account.internal' }` */
  readonly params?: Readonly<Record<string, unknown>>
  /** 可选的修复提示，走同一套翻译 */
  readonly hint?: string
}

export interface SetupCheckSummary {
  /** 检查项标识，例如 `account.auth` */
  readonly id: string
  readonly status: 'passed' | 'failed' | 'skipped'
  readonly durationMs?: number
}

export interface SetupCheckResult {
  /** 服务当前是否已经初始化 */
  readonly initialized: boolean
  /** 唯一提交闸门：没有 error 级问题时为 true */
  readonly canSubmit: boolean
  /** 检查完成时间（ISO 字符串），用于展示“刚刚检查” */
  readonly checkedAt: string
  /** 被检查值的规范化指纹；提交时回传，服务端可识别“检查后又改过” */
  readonly fingerprint?: string
  /** 数组本身保持可变，便于直接作为 zod 输出与序列化结果使用 */
  readonly issues: SetupIssue[]
  readonly checks?: SetupCheckSummary[]
}

export interface SetupCheckRequest<TValues = unknown> {
  readonly mode: SetupCheckMode
  /** 待检查值；update 场景只需传本次变更的配置 */
  readonly values: TValues
  /** update 场景要检查的配置键子集；不传表示 `values` 里出现的全部键 */
  readonly keys?: readonly string[]
  /** update 场景下密钥未改动时，由服务端读取库里的旧值参与检查 */
  readonly useStoredSecrets?: boolean
}

/** 是否存在阻断提交的问题 */
export function hasBlockingIssues(issues: readonly SetupIssue[]): boolean {
  return issues.some(issue => issue.severity === 'error')
}

/** 问题路径转成稳定字符串，用于 Map / DOM id */
export function setupIssuePathKey(path: readonly SetupIssuePathSegment[]): string {
  return path.map(segment => String(segment)).join('.')
}

/**
 * 规范化序列化：对象键排序、忽略 undefined。
 *
 * 用于「值有没有变」的判断和前后端指纹比对。只需要确定性，不需要加密强度；
 * 服务端若要落 sha256，可以对返回值再做一次哈希。
 */
export function canonicalizeSetupValues(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export * from './manifest.js'

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(item => canonicalize(item))
  }

  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
      if (source[key] === undefined) continue
      result[key] = canonicalize(source[key])
    }
    return result
  }

  return value
}
