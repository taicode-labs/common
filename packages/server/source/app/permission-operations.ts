/**
 * 权限操作提取（设计 §5.2）——**框架内置**。
 *
 * 从 OpenAPI 文档的 `paths` 提取可注册的操作目录项：`{ operation, summary?, description?, tags? }`。
 * 行为与各仓原自写实现（release / notice / observai）一致：
 *
 * - 逐 `path` → 逐 method 遍历；
 * - 缺 `operationId` 的条目（如 `parameters` / vendor 扩展）**跳过**；
 * - 缺 `paths` / 空文档 → 返回 `[]`；
 * - `summary` / `description` / `tags` 缺省分别归一为 `''` / `''` / `[]`。
 *
 * 仅供框架内部使用（`auth` 单元的自注册）；**不进** `@taicode/common-server/app` 公共面。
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
