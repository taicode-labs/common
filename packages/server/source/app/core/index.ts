import { registerCookie } from './cookie.js'
import { registerOpenApi } from './openapi.js'
import { registerRequestId } from './request-id.js'
import { registerResponse } from './response.js'
import { registerSchema } from './schema.js'

import type { ConfigEnv } from '../env.js'
import type { DatabaseModule } from '../types.js'
import type { FastifyInstance } from 'fastify'

export { createFastify } from './fastify.js'
export { registerSchema } from './schema.js'
export { registerCookie, resolveCookieNames, resolveCookieDomain } from './cookie.js'
export { registerResponse, createSuccessResponse, createErrorResponse } from './response.js'
export { registerOpenApi, DEFAULT_VERSION, DOC_ROUTE_PREFIX, DOC_SPEC_ROUTE } from './openapi.js'
export { registerRequestId, REQUEST_ID_HEADER, REQUEST_ID_LOG_LABEL } from './request-id.js'
export { createLoggerOptions, LOG_REDACT_PATHS } from './logging.js'

export type { AuthCookieOptions, CookieCoreOptions } from './cookie.js'
export type { ResponseCoreOptions, ResponseEnvelope } from './response.js'
export type { OpenApiCoreOptions } from './openapi.js'

/**
 * core 装配（设计 §5.1 / §7.1 `prepare`）：`schema` → `cookie` → `response` → `openapi`。
 * `requestId` 的响应回吐 hook 一并注册。**全程不依赖 `ctx.config`**（cookie 的值惰性读取）。
 */

export interface CoreRegistrationOptions<Database> {
  env: ConfigEnv
  title: string
  description: string
  version: string
  messages?: Record<string, string>
  database?: DatabaseModule<Database>
  /** 当前配置快照读取器（cookie domain 等惰性取值） */
  readConfig: () => unknown
}

export function registerCore<Database>(
  app: FastifyInstance,
  options: CoreRegistrationOptions<Database>,
): void {
  registerSchema(app) // schema → zod compiler
  registerCookie(app, { env: options.env, readConfig: options.readConfig })
  registerResponse(app, { messages: options.messages, database: options.database })
  registerOpenApi(app, {
    title: options.title,
    description: options.description,
    version: options.version,
  })
  registerRequestId(app) // 响应回吐 x-request-id
}
