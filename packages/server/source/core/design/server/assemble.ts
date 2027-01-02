import Fastify from 'fastify'

import { attachServerIdentity } from '../../builtin/auth/identity.js'
import { attachServerPermissions } from '../../builtin/auth/permissions.js'
import { registerCookie } from '../../builtin/cookie/index.js'
import { registerCors } from '../../builtin/cors/index.js'
import { createLoggerOptions } from '../../builtin/logging/index.js'
import { attachOpenApiSource } from '../../builtin/openapi/index.js'
import { createRequestIdOptions, registerRequestId } from '../../builtin/request-id/index.js'
import { registerResponse } from '../../builtin/response/index.js'
import { installRouteSchemaGuard, registerSchemaCompilers } from '../../builtin/schema/index.js'

import type { CorsConfig } from '../../builtin/cors/index.js'
import type { AnyRouter } from '../router.js'
import type { ConfigEnv } from '@taicode/common-core'
import type { AppIdentity, LoggerLike, PermissionRoleDefinition } from '../unit/types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 最小底层装配：建实例 + 固定契约（schema / 响应信封 / cookie / CORS / requestId / OpenAPI 文档）。
 *
 * 内置模块与能力（auth、rateLimit、system-routes 等）在 `builtin/` 下各有功能目录。
 */

/** 运行期实例：pino logger（`service` / `env` 是 base 字段）+ requestId + `trustProxy` */
export function createFastify(env: ConfigEnv, service: string): FastifyInstance {
  return Fastify({
    trustProxy: true,
    logger: createLoggerOptions(env, service),
    ...createRequestIdOptions(),
  })
}

export interface CoreRegistrationOptions {
  identity: AppIdentity
  /** 服务级角色声明（`defineServer({ manifest: { roles } })`）；未声明按空数组挂载 */
  roles?: readonly PermissionRoleDefinition[]
  /** 业务路由声明：OpenAPI 文档与权限目录的来源（不构造任何单元） */
  routes: readonly AnyRouter[]
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（cookie domain 等惰性取值） */
  readConfig: (key: string) => unknown
}

/**
 * schema 契约 + 装配期元数据：zod compiler、路由 schema 守卫、身份块 / 角色声明挂载。
 */
export function registerSchemaContract(app: FastifyInstance, options: Pick<CoreRegistrationOptions, 'identity' | 'roles'>): void {
  attachServerIdentity(app, options.identity)
  attachServerPermissions(app, options.roles ?? [])
  registerSchemaCompilers(app)
  installRouteSchemaGuard(app)
}

/** 运行期 core：schema 契约 → 文档来源 → cookie → CORS → 响应信封 / 错误映射 → requestId 回吐 */
export async function registerCore(app: FastifyInstance, options: CoreRegistrationOptions): Promise<void> {
  registerSchemaContract(app, options)
  // 文档是路由声明的纯投影：挂在实例上供 `/system/openapi` 与 auth 权限目录共用
  attachOpenApiSource(app, { app: options.identity, routes: options.routes })
  registerCookie(app, { env: options.env, readConfig: options.readConfig })
  await registerCors(app, {
    log: app.log as unknown as LoggerLike,
    readCorsConfig: () => options.readConfig('cors') as CorsConfig | undefined,
  })
  registerResponse(app)
  registerRequestId(app)
}
