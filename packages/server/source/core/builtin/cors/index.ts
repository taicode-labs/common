import cors from '@fastify/cors'

import type { LoggerLike } from '../../design/unit/types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 标准 CORS（设计 §5.1）——允许来源由框架统一写死，不再读任何业务配置。
 *
 * taicode 的各服务共享同一组公共域名（`*.taicode.app` / `*.taicode.dev`），
 * 本地开发则放行 localhost / 127.0.0.1 的任意端口。这样跨域策略不会随数据库
 * 配置漂移，也不需要每个服务各维护一份白名单。`credentials` 固定 `true`。
 */

const PUBLIC_ORIGIN_PATTERNS = [
  /^https:\/\/(?:[a-z0-9-]+\.)*taicode\.app$/i,
  /^https:\/\/(?:[a-z0-9-]+\.)*taicode\.dev$/i,
  /^http:\/\/localhost(?::\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(?::\d+)?$/i,
] as const

/** 公共允许来源判定；浏览器直连（无 Origin）始终放行。 */
export function isAllowedCorsOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true
  return PUBLIC_ORIGIN_PATTERNS.some(pattern => pattern.test(origin))
}

export interface CorsOptions {
  log: LoggerLike
}

export async function registerCors(app: FastifyInstance, _options: CorsOptions): Promise<void> {
  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, isAllowedCorsOrigin(origin))
    },
    credentials: true,
  })
}
