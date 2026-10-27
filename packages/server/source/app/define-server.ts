import { LIFECYCLE_DEPENDENCY_INVALID } from './errors.js'

import type { ServerConfig, Server } from './types.js'

/** 品牌字段值（`Server` 的 `__brand`） */
export const SERVER_BRAND = 'taicode.server'

/**
 * `defineServer()`（设计 §3.2）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 启动是另一个函数（`startServer`）的事——同一份定义可同时喂给「启动」与「出 spec」
 * （`generateOpenApi`）。这也是 `mode` 消失的原因：跳过集由两个入口各自内部固定。
 */
export function defineServer<Database, Services, Config>(
  config: ServerConfig<Database, Services, Config>,
): Server<Database, Services, Config> {
  const server: Server<Database, Services, Config> = {
    ...config,
    __brand: SERVER_BRAND,
  }
  return server
}

/** 供内部/调试使用：判断是否为 `defineServer()` 产物 */
export function isServer(value: unknown): value is Server<unknown, unknown, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { __brand?: unknown }).__brand === SERVER_BRAND
  )
}

export { LIFECYCLE_DEPENDENCY_INVALID }
