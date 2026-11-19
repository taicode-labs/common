import Fastify from 'fastify'

import { registerCookie } from './cookie.js'
import { createLoggerOptions } from './logging.js'
import { registerOpenApi } from './openapi.js'
import { createRequestIdOptions, registerRequestId } from './request-id.js'
import { registerResponse } from './response.js'
import { installRouteSchemaGuard, registerSchema } from './schema.js'

import type { ConfigEnv } from '../env.js'
import type { AppIdentity, ErrorClassifier } from '../types.js'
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
  /** 单元错误分类（各单元定义里声明的分类器按声明序求值） */
  classifyError?: ErrorClassifier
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
  registerResponse(app, { classifyError: options.classifyError })
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
  registerRequestId(app)
}
