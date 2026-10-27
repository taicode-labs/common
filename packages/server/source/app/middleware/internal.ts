import type { ServiceContext } from '../types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 标准中间件单元 → 框架钩子 / 插件 的适配点（设计 §4.2「适配」/ D6）。
 *
 * 公共契约里不出现任何框架内部类型：内置单元（`cors` / `context` / `auth` / `rateLimit`）在
 * **注册期**由框架按各自形态适配（`cors` → `@fastify/cors` 插件；`context` → `decorateRequest`；
 * `auth` / `rateLimit` → 框架钩子）。**自定义标准单元**一律走通用路径：`handle` 被注册为
 * `preValidation` 钩子（`handle` 返回而不调用 `next` 即终止链）。
 */

export const MIDDLEWARE_ADAPTER = Symbol.for('@taicode/common-server/middleware-adapter')

export interface MiddlewareAdapter<Database, Config> {
  register(app: FastifyInstance, ctx: ServiceContext<Database, Config>): void | Promise<void>
}

/** 给内置单元挂上框架适配器（不可枚举，不进入公共契约） */
export function attachAdapter<Database, Config, Unit extends object>(
  unit: Unit,
  adapter: MiddlewareAdapter<Database, Config>,
): Unit {
  Object.defineProperty(unit, MIDDLEWARE_ADAPTER, { value: adapter, enumerable: false })
  return unit
}

export function readAdapter<Database, Config>(
  unit: object,
): MiddlewareAdapter<Database, Config> | undefined {
  return (unit as unknown as Record<symbol, unknown>)[MIDDLEWARE_ADAPTER] as
    | MiddlewareAdapter<Database, Config>
    | undefined
}
