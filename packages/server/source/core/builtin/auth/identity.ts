import type { AppIdentity } from '../../design/unit/types.js'

/**
 * 身份块在 `app` 上的存放键（Symbol，**不进公共契约**）。
 *
 * `defineServer({ manifest: { identity } })` 只属于定义产物；单元 / 插件的 ctx 里没有它
 * （可见性按需收窄），框架内置能力（`auth` 权限自注册 / 系统路由）需要 `service` /
 * `version` 时从这里读。
 */
const SERVER_IDENTITY = Symbol.for('taicode.server/identity')

export function attachServerIdentity(app: unknown, identity: AppIdentity): void {
  Object.defineProperty(app, SERVER_IDENTITY, { value: identity, enumerable: false, configurable: true })
}

export function readServerIdentity(app: unknown): AppIdentity | undefined {
  return (app as Record<symbol, AppIdentity | undefined> | undefined)?.[SERVER_IDENTITY]
}
