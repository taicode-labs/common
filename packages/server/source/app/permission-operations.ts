import type { FastifyInstance, HTTPMethods } from 'fastify'

/**
 * 权限操作提取（设计 §5.2）——**框架内置**。
 *
 * 两条来源：
 *
 * 1. **路由注册表**（`installRegisteredOperations` / `readRegisteredOperations`）：core 装配期
 *    在 root 挂 `onRoute` 钩子，采集每条路由的 `{ method, url, operationId, summary, description, tags }`。
 *    `auth` 的权限自注册只读这张表，**不依赖 `app.swagger()`**（swagger 只负责出文档）。
 * 2. **OpenAPI 文档提取**（`extractPermissionOperations`）：从 `paths` 提取。
 *    各仓的 `onReady` 自注册（如 account 作为签发方走进程内调用）用它与 `app.swagger()` 配合，
 *    **替代各仓自写实现**（已从公共面导出）。
 *
 * 目录元素形状（`{ operation, summary?, description?, tags? }`）与各仓原自写实现一致：
 *
 * - 缺 `operationId` 的条目（如 `parameters` / vendor 扩展 / 文档路由）**跳过**；
 * - 缺 `paths` / 空文档 → 返回 `[]`；
 * - `summary` / `description` / `tags` 缺省分别归一为 `''` / `''` / `[]`。
 */

/** 单条权限操作（对齐 account `POST /permission/operation/register` 的 `operations` 元素） */
export interface PermissionOperation {
  operation: string
  summary: string
  description: string
  tags: string[]
}

/** OpenAPI 操作对象的最小形状（只取提取所需字段） */
interface OpenApiOperationLike {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
}

/** OpenAPI 文档的最小形状（只取 `paths`） */
interface OpenApiSpecLike {
  paths?: Record<string, Record<string, OpenApiOperationLike | undefined> | undefined>
}

/** 单条已注册路由的采集项（`onRoute` 期收集；`operationId` 缺省表示该路由未声明） */
export interface RegisteredOperation {
  method: string
  url: string
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
}

/** 路由 `schema` 的最小形状（只取权限目录所需字段） */
interface RouteSchemaLike {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
}

/** 路由注册表在 `app` 上的存放键（Symbol，不进公共契约） */
const REGISTERED_OPERATIONS = Symbol.for('@taicode/common-server/registered-operations')

/**
 * 在 root 挂 `onRoute` 钩子，收集框架自身可见的**路由注册表**（设计 §5.2）。
 *
 * 必须在**路由注册之前**（core 装配期）调用：钩子挂在 root，随后 `routers` 阶段注册的路由逐条被采集。
 * 该表与 swagger 解耦：swagger 只负责出文档，`auth` 的权限自注册只读这张表。
 */
export function installRegisteredOperations(app: FastifyInstance): void {
  const collected: RegisteredOperation[] = []
  Object.defineProperty(app, REGISTERED_OPERATIONS, {
    value: collected,
    enumerable: false,
    configurable: true,
  })

  app.addHook('onRoute', (routeOptions) => {
    const routeConfig = (routeOptions.config ?? {}) as { swagger?: { exposeHeadRoute?: boolean } }
    // 与 `@fastify/swagger` 同口径：Fastify 默认为 GET 自动生成 HEAD 路由；未显式
    // `config.swagger.exposeHeadRoute = true` 时跳过，避免与 GET 重复（权限目录保持同源）。
    if (routeOptions.method === 'HEAD' && routeConfig.swagger?.exposeHeadRoute !== true) {
      return
    }

    const schema = (routeOptions.schema ?? {}) as RouteSchemaLike
    const methods: readonly HTTPMethods[] = Array.isArray(routeOptions.method)
      ? routeOptions.method
      : [routeOptions.method]
    for (const method of methods) {
      collected.push({
        method,
        url: routeOptions.url,
        operationId: schema.operationId,
        summary: schema.summary,
        description: schema.description,
        tags: schema.tags,
      })
    }
  })
}

/** 读取 root `onRoute` 采集的路由注册表；未安装（未走框架装配）时返回空数组。 */
export function readRegisteredOperations(app: FastifyInstance): RegisteredOperation[] {
  return (
    (app as unknown as Record<symbol, RegisteredOperation[] | undefined>)[REGISTERED_OPERATIONS] ?? []
  )
}

/** 从路由注册表筛出声明了 `operationId` 的项，归一为权限操作目录元素 */
export function toPermissionOperations(operations: readonly RegisteredOperation[]): PermissionOperation[] {
  const result: PermissionOperation[] = []
  for (const entry of operations) {
    if (!entry.operationId) {
      continue
    }
    result.push({
      operation: entry.operationId,
      summary: entry.summary ?? '',
      description: entry.description ?? '',
      tags: entry.tags ?? [],
    })
  }
  return result
}

export function extractPermissionOperations(openApiSpec: unknown): PermissionOperation[] {
  // 出 spec 路径拿到的文档是未知形态；只按结构取字段，缺什么就跳过什么
  const spec = (openApiSpec ?? {}) as OpenApiSpecLike
  const operations: PermissionOperation[] = []

  for (const pathItem of Object.values(spec.paths ?? {})) {
    for (const operation of Object.values(pathItem ?? {})) {
      if (!operation?.operationId) {
        continue
      }
      operations.push({
        operation: operation.operationId,
        summary: operation.summary ?? '',
        description: operation.description ?? '',
        tags: operation.tags ?? [],
      })
    }
  }

  return operations
}
