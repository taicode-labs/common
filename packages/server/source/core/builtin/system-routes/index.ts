import { catchIt, SystemError } from '@taicode/common-base'

import { readOpenApiDocument } from '../openapi/index.js'
import { createSuccessResponse } from '../response/index.js'
import { systemRouteDescriptor } from './descriptors.js'

import type { AppIdentity, AppInstance } from '../../design/unit/types.js'

/**
 * 框架内置系统路由（设计 §5.1）——**框架自动注册、应用侧零注册**。
 *
 * | 方法 | 路径 | 说明 | 信封 `data` |
 * | --- | --- | --- | --- |
 * | GET | `/` | 服务可用性 | `string`（`identity.service`） |
 * | GET | `/health` | k8s probe（NoLoginRequired） | `{ healthy: true }` |
 * | GET | `/system/openapi` | OpenAPI 文档（NoLoginRequired，**原样返回、不套信封**） | — |
 * | POST | `/system/health` | API 版健康检查 | `{ healthy: true }` |
 * | POST | `/system/info` | 版本 + 运行时信息（NoLoginRequired，不含内部配置） | `{ version, runtime }` |
 *
 * 健康检查遍历 services 的**可选** `health()`，任一失败 / 非 `true` → 整体不健康，
 * 抛 `SystemError('UNKNOWN_ERROR', { operation: 'checkHealth' })`（错误码与信封稳定）。
 *
 * `readConfig` 必须是**请求期惰性读取**：出 spec 路径不跑 config 槽位。
 */

interface HealthCheckable {
  health?: () => Promise<boolean>
}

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

/** `/health` 与 `/system/health` 的共用处理器：不健康则抛 `UNKNOWN_ERROR`（probe 依赖 5xx） */
async function assertHealthy(services: Record<string, unknown>): Promise<void> {
  const result = await catchIt(checkHealth(services))
  const ok = result.isError() ? false : result.value
  if (!ok) {
    throw new SystemError('UNKNOWN_ERROR', {
      operation: 'checkHealth',
      cause: result.isError() ? result.error : 'Service health check failed',
    })
  }
}

export interface SystemRoutesOptions {
  readonly identity: AppIdentity
  /** 已构造的 services 实体：健康检查遍历其可选 `health()` */
  readonly services: Record<string, unknown>
  /** 取已加载配置中某个键的访问器（请求期惰性现读；出 spec 路径不得调用） */
  readonly readConfig: (key: string) => unknown
}

/** 注册框架内置系统路由（5 个端点）；必须在业务路由之前调用 */
export function registerSystemRoutes(app: AppInstance, options: SystemRoutesOptions): void {
  const { identity, services, readConfig } = options
  const root = systemRouteDescriptor('GET', '/')
  const health = systemRouteDescriptor('GET', '/health')
  const apiHealth = systemRouteDescriptor('POST', '/system/health')
  const openapi = systemRouteDescriptor('GET', '/system/openapi')
  const info = systemRouteDescriptor('POST', '/system/info')

  app.get('/', { config: { accessControls: [...root.accessControls] }, schema: root.schema }, async () => {
    return createSuccessResponse(identity.service)
  })

  app.get('/health', { config: { accessControls: [...health.accessControls] }, schema: health.schema }, async () => {
    await assertHealthy(services)
    return createSuccessResponse({ healthy: true })
  })

  app.post('/system/health', { config: { accessControls: [...apiHealth.accessControls] }, schema: apiHealth.schema }, async () => {
    await assertHealthy(services)
    return createSuccessResponse({ healthy: true })
  })

  // 原样返回、不套信封：文档是机器可读契约。返回已序列化字符串，`preSerialization` 不会介入
  app.get('/system/openapi', { config: { accessControls: [...openapi.accessControls] }, schema: openapi.schema }, async (_request, reply) => {
    const document = readOpenApiDocument(app)
    if (document === undefined) {
      throw new SystemError('UNKNOWN_ERROR', { operation: 'getOpenApiDocument', cause: 'OpenAPI 文档未挂载' })
    }
    return reply.type('application/json').send(JSON.stringify(document))
  })

  // ⚠️ 公开接口：任何从这里出去的字段都等于公开；管理员配置永远不返回
  app.post('/system/info', { config: { accessControls: [...info.accessControls] }, schema: info.schema }, async () => {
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
