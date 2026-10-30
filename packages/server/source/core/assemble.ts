import Fastify from 'fastify'

import { installRegisteredOperations } from './modules/permission-operations/index.js'
import { registerCookie } from './modules/cookie/index.js'
import { registerRequestContext } from './modules/context/index.js'
import { attachServerIdentity } from './modules/identity/index.js'
import { createLoggerOptions } from './modules/logging/index.js'
import { registerOpenApi } from './modules/openapi/index.js'
import { createRequestIdOptions, registerRequestId } from './modules/request-id/index.js'
import { registerResponse } from './modules/response/index.js'
import { registerSchema } from './modules/schema/index.js'

import type { ErrorClassifier } from './modules/response/index.js'
import type { ConfigEnv } from './env.js'
import type { AppIdentity } from './types.js'
import type { FastifyInstance } from 'fastify'

/**
 * core 步骤 `createFastify`（`prepare`）。
 *
 * **总是**建 pino logger（level = `LOG_LEVEL`，默认 `info`） + 内置 `requestId`（入站 `x-request-id`
 * 复用 / `randomUUID`，日志字段 `requestId`）。`trustProxy: true` 与四家现状一致。
 *
 * 固定装配，**不从包对外导出**：对外入口只有 `defineServer` / `startServer` / `generateOpenApi`。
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
 * core 装配（固定序，不可替换）：`identity` → `schema` → `requestContext` → `cookie` → `response`
 * → `openapi` → 路由注册表 → `requestId` 回吐。
 *
 * 全部为框架内置能力，**不暴露选项面**；`request.ctx` 的装配也在这一步完成（`type-augment` 的
 * 类型承诺因此总有运行期对应物）。**构造期不读配置**（`cookie` 的 domain 在请求期惰性读取），
 * 故出 spec 路径（`readConfig` 不可用）不会触发。
 */
export async function registerCore(app: FastifyInstance, options: CoreRegistrationOptions): Promise<void> {
  attachServerIdentity(app, options.identity)
  registerSchema(app) // schema → zod compiler
  registerRequestContext(app) // request.ctx（type-augment 承诺的运行期对应物）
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
