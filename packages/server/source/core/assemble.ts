import Fastify from 'fastify'

import { registerCookie } from './modules/cookie/index.js'
import { registerRequestContext } from './modules/context/index.js'
import { attachServerIdentity } from './modules/identity/index.js'
import { createLoggerOptions } from './modules/logging/index.js'
import { registerOpenApi } from './modules/openapi/index.js'
import { attachServerPermissions } from './modules/permissions/index.js'
import { createRequestIdOptions, registerRequestId } from './modules/request-id/index.js'
import { registerResponse } from './modules/response/index.js'
import { installRouteSchemaGuard, registerSchema } from './modules/schema/index.js'

import type { ErrorClassifier } from './modules/response/index.js'
import type { ConfigEnv } from './env.js'
import type { AppIdentity, PermissionsConfig } from './types.js'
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

/**
 * 出文档用的**最小实例**（`generateOpenApi` 专用）。
 *
 * 没有 logger、没有 `requestId`、没有 `trustProxy`——这些只在**有请求**时才有意义，
 * 而构建期一条请求都不会发。`logger: false` 下 `app.log` 仍是 `abstract-logging` 的
 * 空实现，满足 `LoggerLike`，因此下游单元拿到的 `ctx.log` 调用不会炸，也不会产生输出。
 */
export function createDocumentFastify(): FastifyInstance {
  return Fastify({ logger: false })
}

/** core 装配入参 */
export interface CoreRegistrationOptions {
  /** 身份块（`service` / `title` / `version`）：openapi + 内置单元从这里读 */
  identity: AppIdentity
  /**
   * 服务级角色声明（`defineServer({ permissions })`，**可选**）。
   *
   * 它不进任何分层依赖，只是被挂到 `app` 上、由 `auth` 自注册时与操作目录一并上报
   * （见 `modules/permissions`）。缺省 = 不声明角色。
   */
  permissions?: PermissionsConfig
  env: ConfigEnv
  /** 资源错误分类（各资源经 `ctx.registerClassifyError` 注册；缺省 = 落 `UNKNOWN_ERROR`） */
  classifyResourceError?: ErrorClassifier
  /** 取**已加载**配置中某个键的访问器（cookie domain 等**惰性**取值；不得在构造期调用） */
  readConfig: (key: string) => unknown
}

/**
 * **schema 契约**（固定序，不可替换）：`identity` + `permissions` → `schema`（zod compiler）→ 路由契约守卫。
 *
 * 两个入口都必须有它：
 * - `startServer` 要让 zod 真的校验/序列化请求，并让「路由缺 `schema`」在注册处就失败；
 * - `generateOpenApi` 要把 zod 转成 JSON Schema 出文档，也要同一个守卫——**文档就是权限目录**，
 *   构建期放过的路由会在线上变成「接口永远判不过」。
 *
 * 单独成函数是为了让「运行期 core」与「文档 core」两条装配路径共用同一段契约，
 * 而不用把整段运行期能力拖进出文档路径。
 *
 * `identity` / `permissions` 在这里（而不是在各自消费方里）挂到 `app`：装配只有一个出口，
 * 内置单元（`auth`）在 `onReady` 时读到的就一定是本次装配的那份声明。
 */
export function registerSchemaContract(app: FastifyInstance, options: Pick<CoreRegistrationOptions, 'identity' | 'permissions'>): void {
  attachServerIdentity(app, options.identity)
  attachServerPermissions(app, options.permissions?.roles ?? [])
  registerSchema(app) // schema → zod compiler
  installRouteSchemaGuard(app) // 强制所有路由声明 schema（含 operationId / summary / description / tags）
}

/**
 * **文档 core**（`generateOpenApi` 专用）：schema 契约 + swagger。
 *
 * 只有这三件事与「把 zod schema 转成 OpenAPI 文档」有关：身份（`info.title` /
 * `info.version`）、zod compiler（转换前得能读懂 zod）、守卫（不让文档缺条目）、swagger（转换器）。
 * `requestContext` / `cookie` / `response` / `requestId` 全部**不装**——它们只影响
 * 请求怎么被处理，而构建期一条请求都不会发。
 */
export async function registerDocumentCore(app: FastifyInstance, options: Pick<CoreRegistrationOptions, 'identity' | 'permissions'>): Promise<void> {
  registerSchemaContract(app, options)
  // await：确定性冲刷插件队列，保证 swagger 的 root `onRoute` 钩子在路由注册之前就位
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
}

/**
 * core 装配（固定序，不可替换）：`identity` → `schema`（+ 路由契约守卫）→ `requestContext`
 * → `cookie` → `response` → `openapi` → `requestId` 回吐。
 *
 * 全部为框架内置能力，**不暴露选项面**；`request.ctx` 的装配也在这一步完成（`type-augment` 的
 * 类型承诺因此总有运行期对应物）。**构造期不读配置**（`cookie` 的 domain 在请求期惰性读取），
 * 故出 spec 路径（`readConfig` 不可用）不会触发。
 *
 * 这里**不建路由注册表**：权限目录直接由 `app.swagger()` 生成的文档派生（OpenAPI 是唯一来源）。
 */
export async function registerCore(app: FastifyInstance, options: CoreRegistrationOptions): Promise<void> {
  registerSchemaContract(app, options)
  registerRequestContext(app) // request.ctx（type-augment 承诺的运行期对应物）
  registerCookie(app, { env: options.env, readConfig: options.readConfig })
  registerResponse(app, { classifyResourceError: options.classifyResourceError })
  // await：确定性冲刷插件队列，保证 swagger 的 root `onRoute` 钩子在路由注册之前就位
  await registerOpenApi(app, {
    title: options.identity.title,
    version: options.identity.version,
  })
  registerRequestId(app) // 响应回吐 x-request-id
}
