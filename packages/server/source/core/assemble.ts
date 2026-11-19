import Fastify from 'fastify'

import { registerCookie } from './modules/cookie/index.js'
import { createLoggerOptions } from './modules/logging/index.js'
import { registerOpenApi } from './modules/openapi/index.js'
import { createRequestIdOptions, registerRequestId } from './modules/request-id/index.js'
import { registerResponse } from './modules/response/index.js'
import { installRouteSchemaGuard, registerSchema } from './modules/schema/index.js'

import type { ConfigEnv } from './modules/env/index.js'
import type { AppIdentity } from './types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 最小底层装配：建实例 + 固定契约（schema / 响应信封 / cookie / requestId / OpenAPI 文档）。
 *
 * 业务侧的功能中间件（auth、权限、CORS、限流、系统路由）不在这里，后续从 `old/` 迁回。
 */

/** 运行期实例：pino logger + requestId + `trustProxy` */
export function createFastify(env: ConfigEnv): FastifyInstance {
  return Fastify({
    trustProxy: true,
    logger: createLoggerOptions(env),
    ...createRequestIdOptions(),
  })
}

/** 出文档用的最小实例：没有 logger / requestId / trustProxy（构建期一条请求都不会发） */
export function createDocumentFastify(): FastifyInstance {
  return Fastify({ logger: false })
}

export interface CoreRegistrationOptions {
  identity: AppIdentity
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（cookie domain 等惰性取值） */
  readConfig: (key: string) => unknown
}

/** schema 契约：zod compiler + 路由 schema 守卫 */
export function registerSchemaContract(app: FastifyInstance): void {
  registerSchema(app)
  installRouteSchemaGuard(app)
}

/** 文档 core：schema 契约 + swagger（`generateOpenApi` 专用） */
export async function registerDocumentCore(app: FastifyInstance, options: Pick<CoreRegistrationOptions, 'identity'>): Promise<void> {
  registerSchemaContract(app)
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
}

/** 运行期 core：schema 契约 → cookie → 响应信封 / 错误映射 → swagger → requestId 回吐 */
export async function registerCore(app: FastifyInstance, options: CoreRegistrationOptions): Promise<void> {
  registerSchemaContract(app)
  registerCookie(app, { env: options.env, readConfig: options.readConfig })
  registerResponse(app)
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
  registerRequestId(app)
}
