import { createAuthMiddleware } from './auth.js'
import { createContextMiddleware } from './context.js'
import { createCorsMiddleware } from './cors.js'

import type { MiddlewareUnit, ServiceContext } from '../types.js'

/**
 * 默认中间件预设（设计 §5.2）：`[cors, context, auth]`。
 *
 * 顺序 `cors → context → auth` 只是**预设内容**，不是框架常量：可 `...defaultMiddlewares(ctx)`
 * 后替换 / 插入 / 删除任意项。`rateLimit` **不在**预设内（唯一一个默认不装的项）。
 */
export function defaultMiddlewares<Database = unknown, Config = unknown>(
  _ctx: ServiceContext<Database, Config>,
): MiddlewareUnit<Database, Config>[] {
  // 预设不使用 ctx（设计 §5.2：预设只是内容，可被调用方整体替换）
  void _ctx
  return [createCorsMiddleware(), createContextMiddleware(), createAuthMiddleware()]
}
