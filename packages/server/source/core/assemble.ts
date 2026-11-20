import Fastify from 'fastify'

import { registerCors } from './modules/cors/index.js'
import { registerCookie } from './modules/cookie/index.js'
import { attachServerIdentity } from './modules/identity/index.js'
import { createLoggerOptions } from './modules/logging/index.js'
import { registerOpenApi } from './modules/openapi/index.js'
import { attachServerPermissions } from './modules/permissions/index.js'
import { createRequestIdOptions, registerRequestId } from './modules/request-id/index.js'
import { registerResponse } from './modules/response/index.js'
import { installRouteSchemaGuard, registerSchema } from './modules/schema/index.js'

import type { CorsConfig } from './modules/cors/index.js'
import type { ConfigEnv } from './modules/env/index.js'
import type { AppIdentity, LoggerLike, PermissionRoleDefinition } from './types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 最小底层装配：建实例 + 固定契约（schema / 响应信封 / cookie / CORS / requestId / OpenAPI 文档）。
 *
 * 业务侧的能力单元与插件（auth、rateLimit）在 `capabilities/`，系统路由在 `modules/system-routes`。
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
  /** 服务级角色声明（`defineServer({ roles })`）；未声明按空数组挂载 */
  roles?: readonly PermissionRoleDefinition[]
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（cookie domain 等惰性取值） */
  readConfig: (key: string) => unknown
}

/**
 * schema 契约 + 装配期元数据：zod compiler、路由 schema 守卫、身份块 / 角色声明挂载。
 *
 * 两个入口（`startServer` / `generateOpenApi`）都经过这里，所以「挂在 app 上」只有一处，
 * 不会出现「运行期有、出文档没有」的分叉。
 */
export function registerSchemaContract(app: FastifyInstance, options: Pick<CoreRegistrationOptions, 'identity' | 'roles'>): void {
  attachServerIdentity(app, options.identity)
  attachServerPermissions(app, options.roles ?? [])
  registerSchema(app)
  installRouteSchemaGuard(app)
}

/** 文档 core：schema 契约 + swagger（`generateOpenApi` 专用） */
export async function registerDocumentCore(app: FastifyInstance, options: Pick<CoreRegistrationOptions, 'identity' | 'roles'>): Promise<void> {
  registerSchemaContract(app, options)
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
}

/** 运行期 core：schema 契约 → cookie → CORS → 响应信封 / 错误映射 → swagger → requestId 回吐 */
export async function registerCore(app: FastifyInstance, options: CoreRegistrationOptions): Promise<void> {
  registerSchemaContract(app, options)
  registerCookie(app, { env: options.env, readConfig: options.readConfig })
  await registerCors(app, {
    log: app.log as unknown as LoggerLike,
    readCorsConfig: () => options.readConfig('cors') as CorsConfig | undefined,
  })
  registerResponse(app)
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
  registerRequestId(app)
}
