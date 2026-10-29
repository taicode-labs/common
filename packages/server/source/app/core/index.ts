import Fastify from 'fastify'

import { installRegisteredOperations } from './permission-operations.js'
import { registerCookie } from './cookie.js'
import { attachServerIdentity } from './identity.js'
import { createLoggerOptions } from './logging.js'
import { registerOpenApi } from './openapi.js'
import { createRequestIdOptions, registerRequestId } from './request-id.js'
import { registerResponse } from './response.js'
import { registerSchema } from './schema.js'

import type { ErrorClassifier } from './response.js'
import type { ConfigEnv } from '../env.js'
import type { AppIdentity } from '../types.js'
import type { FastifyInstance } from 'fastify'

export { registerCookie } from './cookie.js'
export { registerResponse, createSuccessResponse, createErrorResponse } from './response.js'
export { registerOpenApi, DOC_ROUTE_PREFIX, DOC_SPEC_ROUTE } from './openapi.js'
export { registerRequestId, REQUEST_ID_HEADER } from './request-id.js'
export { createLoggerOptions } from './logging.js'
export { readServerIdentity } from './identity.js'

export type { AuthCookieOptions, CookieCoreOptions } from './cookie.js'
export type { ResponseCoreOptions, ResponseEnvelope, ErrorClassifier } from './response.js'
export type { OpenApiCoreOptions } from './openapi.js'

/**
 * core 步骤 `createFastify`（`prepare`）。
 *
 * **总是**建 pino logger（level = `LOG_LEVEL`，默认 `info`） + 内置 `requestId`（入站 `x-request-id`
 * 复用 / `randomUUID`，日志字段 `requestId`）。`trustProxy: true` 与四家现状一致。
 */
export function createFastify(env: ConfigEnv): FastifyInstance {
  return Fastify({
    trustProxy: true,
    logger: createLoggerOptions(env),
    ...createRequestIdOptions(),
  })
}

/** core 装配入参 */
export interface CoreRegistrationOptions {
  /** 身份块（`service` / `title` / `version`）：openapi + 内置单元从这里读 */
  identity: AppIdentity
  env: ConfigEnv
  /** 资源错误分类（各资源经 `ctx.registerClassifyError` 注册；缺省 = 落 `UNKNOWN_ERROR`） */
  classifyResourceError?: ErrorClassifier
  /** 取**已加载**配置中某个键的访问器（cookie domain 等**惰性**取值；不得在构造期调用） */
  readConfig: (key: string) => unknown
}

/**
 * core 装配：`schema` → `cookie` → `response` → `openapi` → 路由注册表。
 * `requestId` 的响应回吐 hook 一并注册。**构造期不读配置**（`cookie` 的 domain 在请求期惰性读取），
 * 故出 spec 路径（`readConfig` 不可用）不会触发。
 */
export async function registerCore(app: FastifyInstance, options: CoreRegistrationOptions): Promise<void> {
  attachServerIdentity(app, options.identity)
  registerSchema(app) // schema → zod compiler
  registerCookie(app, { env: options.env, readConfig: options.readConfig })
  registerResponse(app, { classifyResourceError: options.classifyResourceError })
  // await：确定性冲刷插件队列，保证 swagger 的 root `onRoute` 钩子在路由注册之前就位
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
  // 路由注册表：在 routers 阶段之前挂 root `onRoute`，供 `auth` 权限自注册读取（与 swagger 解耦）
  installRegisteredOperations(app)
  registerRequestId(app) // 响应回吐 x-request-id
}
