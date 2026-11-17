import { catchIt, SystemError } from '@taicode/common-base'
import { z } from 'zod'

import { createSuccessResponse } from '../response/index.js'
import { routerSchema } from '../schema/router-schema.js'

import type { AppInstance, OpenApiDocument } from '../../fastify.js'
import type { AppIdentity } from '../../identity.js'

/**
 * 框架内置系统路由（`app/core/system-routes.ts`）——**框架自动注册、应用侧零注册**。
 *
 * 背景：各应用此前各自维护一份 `modules/system/router.ts`（account / release / notice /
 * expense / open-trade / observai 各写一份），契约容易漂移。现收进框架 core，由 `registerSystemRoutesStep`
 * 在 `routers` 阶段**之前**统一注册，从 `AppIdentity` + `ctx.services` + `ctx.readConfig` 派生。
 *
 * 与既有应用 router 对齐的契约（路径 / 方法 / 响应信封 / NoLogin 语义）：
 *
 * | 方法 | 路径 | 说明 | 信封 `data` |
 * |------|------|------|-------------|
 * | GET  | `/`              | 服务可用性 | `string`（`identity.service`） |
 * | GET  | `/health`        | k8s probe（NoLoginRequired） | `{ healthy: true }` |
 * | GET  | `/system/openapi`| OpenAPI 文档（NoLoginRequired，**原样返回、不套信封**） | — |
 * | POST | `/system/health` | API 版健康检查 | `{ healthy: true }` |
 * | POST | `/system/info`   | 版本 + 运行时信息（NoLoginRequired，**不得含管理员等内部配置**） | `{ version, runtime }` |
 *
 * 健康检查：遍历 `services` 的**可选** `health()`，任一失败 / 非 `true` → 整体不健康，
 * 抛 `SystemError('UNKNOWN_ERROR', { operation: 'healthCheck' })`（错误码与信封稳定，不得改）。
 *
 * `readConfig` 为**请求期惰性读取**（出 spec 路径不跑 `config` 槽位，故任何读取都必须发生在
 * 请求处理器内，而非注册期）。
 */

/**
 * 响应信封助手：**直接用 `core/response` 的实现**。
 *
 * 这里曾经保留一份更窄的本地副本，理由写的是「框架的 `createSuccessResponse`
 * 返回 `status: string` 过宽」——那其实是框架自己的类型缺陷（见 `core/modules/response`
 * 里 `SuccessResponse` 的说明），修在源头之后副本就没有存在理由了。
 *
 * 同一个信封在一个仓里有多份实现，迟早会出现「某一份改了、其他没改」的局部不一致，
 * 而它们的目标形状本应完全一样。
 */

/** 响应信封（成功 `status: 'SUCCESS'`；错误 `data: null`，`status` 放稳定错误码字符串） */
function successEnvelope<T extends z.ZodType>(data: T): z.ZodObject<{ status: z.ZodEnum<{ SUCCESS: 'SUCCESS' }>; message: z.ZodString; data: T }> {
  return z.object({
    status: z.enum(['SUCCESS']),
    message: z.string(),
    data,
  })
}

/** 错误分支信封：`status` 放开为字符串（错误码集合不由框架枚举），`data` 恒为 `null` */
function errorEnvelope(): z.ZodObject<{ status: z.ZodString; message: z.ZodString; data: z.ZodNull }> {
  return z.object({
    status: z.string(),
    message: z.string(),
    data: z.null(),
  })
}

/** 200 / 400 / 500 三分支响应（与各应用 `responseSchema` 同形） */
function responseEnvelopeSchema<T extends z.ZodType>(data: T) {
  return {
    200: successEnvelope(data),
    400: errorEnvelope(),
    500: errorEnvelope(),
  }
}

const RootSchema = routerSchema({
  operationId: 'getRoot',
  summary: '根路由',
  tags: ['系统'],
  description: '服务可用性检查（无需认证）',
  permissions: [],
  response: responseEnvelopeSchema(z.string()),
})

const HealthCheckSchema = routerSchema({
  operationId: 'healthCheck',
  summary: '健康检查',
  tags: ['系统'],
  description: '检查服务及其依赖是否正常运行（无需认证，用于 k8s readiness/liveness probe）',
  permissions: [],
  response: responseEnvelopeSchema(z.object({ healthy: z.boolean().describe('服务是否健康') })),
})

const SystemHealthCheckSchema = routerSchema({
  operationId: 'systemHealthCheck',
  summary: '健康检查（API）',
  tags: ['系统'],
  description: '检查服务及其依赖是否正常运行（API 调用版）',
  permissions: [],
  response: responseEnvelopeSchema(z.object({ healthy: z.boolean().describe('服务是否健康') })),
})

const SystemInfoSchema = routerSchema({
  operationId: 'getSystemInfo',
  summary: '获取系统信息',
  tags: ['系统'],
  description: '获取系统版本、运行时配置等信息（无需认证）',
  permissions: [],
  response: responseEnvelopeSchema(
    z.object({
      version: z
        .object({
          app: z.string().describe('应用版本'),
          name: z.string().describe('应用名称（`identity.service`）'),
          title: z.string().describe('应用标题（`identity.title`）'),
          node: z.string().describe('Node.js 版本'),
          platform: z.string().describe('运行平台'),
          buildTime: z.string().optional().describe('构建时间'),
          gitCommit: z.string().optional().describe('Git 提交哈希'),
        })
        .describe('版本信息'),
      runtime: z
        .object({
          serverUrl: z.string().nullable().describe('服务公网地址'),
          cookieNames: z
            .array(z.string())
            .describe('Cookie 名称列表（取自已加载配置的 `server.cookieNames`）'),
        })
        .describe('运行时配置'),
    }),
  ),
})

/** 带可选 `health()` 的 service 形状（框架只看 `health`，其余透传） */
interface HealthCheckable {
  health?: () => Promise<boolean>
}

/** `server` 配置的容错读取形状（各仓字段名不完全一致：`serverUrl` / `url` 皆收） */
interface ServerConfigLike {
  url?: string
  serverUrl?: string
  cookieNames?: string[]
}

function readStringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined
}

/** 遍历 services 的可选 `health()`：任一失败 / 非 `true` → false */
async function checkHealth(services: Record<string, unknown>): Promise<boolean> {
  for (const service of Object.values(services)) {
    const health = (service as HealthCheckable | undefined)?.health
    if (typeof health !== 'function') {
      continue
    }
    const result = await catchIt(health())
    if (result.isError()) {
      return false
    }
    if (result.value !== true) {
      return false
    }
  }
  return true
}

/** `/health` 与 `/system/health` 的共用处理器：不健康则抛 `UNKNOWN_ERROR`（k8s probe 依赖 5xx） */
async function assertHealthy(services: Record<string, unknown>): Promise<void> {
  const result = await catchIt(checkHealth(services))
  const ok = result.isError() ? false : result.value
  if (!ok) {
    throw new SystemError('UNKNOWN_ERROR', {
      operation: 'healthCheck',
      cause: result.isError() ? result.error : 'Service health check failed',
    })
  }
}

/** `GET /system/openapi` 的路由元信息 */
const OpenApiSpecSchema = routerSchema({
  operationId: 'getOpenApiDocument',
  summary: '获取 OpenAPI 文档',
  tags: ['系统'],
  description: '返回本服务的 OpenAPI 文档（无需认证，原样返回、不套响应信封）',
  permissions: [],
})

export interface SystemRoutesOptions {
  /** 身份块（`service` / `title` / `version`）：`GET /` 与 `/system/info` 从这里派生 */
  identity: AppIdentity
  /** 已构造的 services 实体（`ctx.services`）：健康检查遍历其可选 `health()` */
  services: Record<string, unknown>
  /** 取**已加载**配置中某个键的访问器（请求期惰性现读；出 spec 路径不得调用） */
  readConfig: (key: string) => unknown
}

/**
 * 注册框架内置系统路由（5 个端点）。由 `registerSystemRoutesStep` 在 `server.routers(...)` **之前**调用，
 * 保证框架路由先就位。
 */
export function registerSystemRoutes(app: AppInstance, options: SystemRoutesOptions): void {
  const { identity, services, readConfig } = options

  // GET / —— 服务可用性（服务名取自身份块）
  app.get('/', { config: { accessControls: ['NoLoginRequired'] }, schema: RootSchema }, async () => {
    return createSuccessResponse(identity.service)
  })

  // GET /health —— k8s probe（保持 GET，NoLoginRequired）
  app.get('/health', { config: { accessControls: ['NoLoginRequired'] }, schema: HealthCheckSchema }, async () => {
    await assertHealthy(services)
    return createSuccessResponse({ healthy: true })
  })

  // POST /system/health —— API 版健康检查
  app.post('/system/health', { schema: SystemHealthCheckSchema }, async () => {
    await assertHealthy(services)
    return createSuccessResponse({ healthy: true })
  })

  // GET /system/openapi —— OpenAPI 文档出口（NoLoginRequired）
  //
  // **原样返回、不套信封**：文档是机器可读契约（各仓 `api-gen` / `openapi-ts` 直接消费），
  // 包一层 `{ status, message, data }` 就不再是合法 OpenAPI 文档。
  // 实现上返回**已序列化的 JSON 字符串**：Fastify 对 `string` payload 不触发
  // `preSerialization`，`core/response` 的统一信封因而不会介入；`content-type` 显式设为
  // `application/json` 保证客户端按 JSON 解析。
  app.get('/system/openapi', { config: { accessControls: ['NoLoginRequired'] }, schema: OpenApiSpecSchema }, async (_request, reply) => {
    const document = app.swagger() as OpenApiDocument
    return reply.type('application/json').send(JSON.stringify(document))
  })

  // POST /system/info —— 版本 + 运行时（请求期现读配置）
  //
  // ⚠️ **这是公开接口**（不含 `admin` 等内部配置）：任何从这里出去的字段都等于公开。
  // 管理员用户名 / 内部账号列表这类信息**永远不返回**——它是撞库与提权的直接输入，
  // 不是「运行时信息」。需要排查管理员配置走运维通道（日志 / 数据库），不走 HTTP。
  //
  // `NoLoginRequired` 与「它是公开接口」是同一件事的两半，必须成对声明：少了这一行，
  // auth 中间件会把探活 / 版本查询挡成 400，客户端与探针都拿不到运行时信息。
  app.post('/system/info', { config: { accessControls: ['NoLoginRequired'] }, schema: SystemInfoSchema }, async () => {
    const server = readConfig('server') as ServerConfigLike | null | undefined

    return createSuccessResponse({
      version: {
        app: identity.version,
        name: identity.service,
        title: identity.title,
        node: process.version,
        platform: process.platform,
        buildTime: process.env.BUILD_TIME,
        gitCommit: process.env.GIT_COMMIT,
      },
      runtime: {
        serverUrl: server?.url ?? server?.serverUrl ?? null,
        cookieNames: readStringArray(server?.cookieNames) ?? [],
      },
    })
  })
}
