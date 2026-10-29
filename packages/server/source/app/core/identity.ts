import type { AppIdentity } from '../types.js'

/**
 * 身份块在 `app` 上的存放键（Symbol，**不进公共契约**）。
 *
 * `defineServer({ app })` 的身份块只属于定义产物；`middlewares` / `routers` 的 ctx 里没有它
 * （可见性按需收窄），框架内置单元（`auth` 权限自注册 / `rateLimit` 前缀）需要 `service` /
 * `version` 时从这里读。
 */
export const SERVER_IDENTITY = Symbol.for('taicode.server/identity')

export function attachServerIdentity(app: unknown, identity: AppIdentity): void {
  Object.defineProperty(app, SERVER_IDENTITY, { value: identity, enumerable: false, configurable: true })
}

export function readServerIdentity(app: unknown): AppIdentity | undefined {
  return (app as Record<symbol, AppIdentity | undefined> | undefined)?.[SERVER_IDENTITY]
}
