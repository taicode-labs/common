import { createAuthMiddleware } from './auth.js'
import { createContextMiddleware } from './context.js'
import { createCorsMiddleware } from './cors.js'

import type { MiddlewareContext, MiddlewareUnit } from '../types.js'

export { createCorsMiddleware } from './cors.js'
export { createContextMiddleware } from './context.js'
export { createAuthMiddleware, defaultAuthSkip } from './auth.js'
export { createRateLimitMiddleware } from './rate-limit.js'

export type { CorsMiddlewareOptions } from './cors.js'
export type { ContextMiddlewareOptions } from './context.js'
export type {
  AccountIntegrationConfig,
  AuthMiddlewareOptions,
  AuthSkip,
  AuthVerifyInput,
  AuthVerifyMetadata,
  AuthVerifyResult,
} from './auth.js'
export type { RateLimitMiddlewareOptions } from './rate-limit.js'

/**
 * 默认中间件预设：`[cors, context, auth]`。
 *
 * 顺序 `cors → context → auth` 只是**预设内容**，不是框架常量：可 `...defaultMiddlewares(ctx)`
 * 后替换 / 插入 / 删除任意项。`rateLimit` **不在**预设内（唯一一个默认不装的项）。
 */
export function defaultMiddlewares<C = unknown, S = unknown>(
  ctx: MiddlewareContext<C, S>,
): MiddlewareUnit[] {
  return [createCorsMiddleware(ctx), createContextMiddleware(), createAuthMiddleware(ctx)]
}
