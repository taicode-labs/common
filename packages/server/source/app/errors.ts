/**
 * 错误契约（设计 §5.1 / D7）。
 *
 * 框架直接提供并导出 `UserError` / `SystemError`（复用 `@taicode/common-base` 的 `Symbol.for`
 * 品牌实现）；业务必须抛出二者，状态码映射由框架固定（`UserError`→400、`SystemError`→500），
 * 不存在 `errors` 配置项、不存在 `mapStatus`。
 */
export { UserError, SystemError } from '@taicode/common-base'

/**
 * 装配期守卫失败码（设计 §5.1 / §5.3）。
 *
 * 由框架在装配期以 `SystemError` 抛出：某个单元声明了已移除的 `dependsOn`
 * （`services` 之间不得相互依赖）。业务不构造、不捕获。
 */
export const SERVICE_DEPENDENCY_NOT_ALLOWED = 'SERVICE_DEPENDENCY_NOT_ALLOWED'
