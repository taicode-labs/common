/**
 * 错误契约（设计 §5.1 / D7）。
 *
 * 框架直接提供并导出 `UserError` / `SystemError`（复用 `@taicode/common-base` 的 `Symbol.for`
 * 品牌实现）；业务必须抛出二者，状态码映射由框架固定（`UserError`→400、`SystemError`→500），
 * 不存在 `errors` 配置项、不存在 `mapStatus`。
 */
export { UserError, SystemError } from '@taicode/common-base'

/** 装配期依赖校验失败码（设计 §4.1） */
export const LIFECYCLE_DEPENDENCY_INVALID = 'LIFECYCLE_DEPENDENCY_INVALID'

/**
 * 装配期依赖校验错误（设计 §4.1 / §5.3）。
 *
 * **仅由框架在装配期抛出**，业务不构造；`code` 固定为 `LIFECYCLE_DEPENDENCY_INVALID`，
 * `message` 固定包含 `service`、阶段名、涉及的全部有效名字（成环时附环路路径）。
 * 不可关闭、不可跳过。
 */
export class LifecycleDependencyError extends Error {
  public readonly code = LIFECYCLE_DEPENDENCY_INVALID

  public constructor(message: string) {
    super(message)
    this.name = 'LifecycleDependencyError'
  }
}
