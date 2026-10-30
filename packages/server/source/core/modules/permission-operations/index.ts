/**
 * 权限操作提取（设计 §5.2）——**框架内置**。
 *
 * **唯一来源是 OpenAPI 文档**：`openapi` 已是 core 内置能力（§5.1），文档里的 `paths` 就是
 * 本服务对外的完整操作面。权限目录直接从文档提取，**不再自建第二份路由注册表**——两套来源
 * 必然漂移（`HEAD` / 前缀 / 插件路由的处理只要有一处不同就会对不上）。
 *
 * 文档里有什么就是什么：框架不给任何路由开「不进文档」的口子，因此也不存在
 * 「路由活着、权限系统里却没有」的隐式状态。
 *
 * 目录元素形状（`{ operation, summary?, description?, tags? }`）与各仓原自写实现一致：
 *
 * - 缺 `operationId` 的条目（如 `parameters` / vendor 扩展）**跳过**；
 * - 缺 `paths` / 空文档 → 返回 `[]`；
 * - `summary` / `description` / `tags` 缺省分别归一为 `''` / `''` / `[]`。
 *   （正常路径下不会发生：core 的 schema 守卫已在注册期强制四项齐全。）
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
