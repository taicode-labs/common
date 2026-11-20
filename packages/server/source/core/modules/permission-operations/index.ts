/**
 * 权限操作提取（设计 §5.2）——**框架内置**。
 *
 * **唯一来源是 OpenAPI 文档**：文档里的 `paths` 就是本服务对外的完整操作面。权限目录直接
 * 从文档提取，不再自建第二份路由注册表——两套来源必然漂移。
 *
 * `x-permissions` 是**角色 key 数组**（来自 `routerSchema({ permissions })`），不是角色
 * 声明对象：元数据由 `defineServer({ roles })` 声明一次，与操作目录一起上报。
 */

/** 单条权限操作（对齐 account 的 `operations` 元素） */
export interface PermissionOperation {
  operation: string
  summary: string
  description: string
  tags: string[]
  /** 该操作要求的角色 key（`x-permissions`）；空 = 不自动绑定 */
  permissions: string[]
}

/** 从 OpenAPI 文档提取出的操作目录（只含操作） */
export interface PermissionCatalog {
  operations: PermissionOperation[]
}

interface OpenApiOperationLike {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
  'x-permissions'?: unknown
}

interface OpenApiSpecLike {
  paths?: Record<string, Record<string, OpenApiOperationLike | undefined> | undefined>
}

/** 把未知形态的 `x-permissions` 归一成角色 key 数组（保序去重、丢弃空值） */
function readPermissionKeys(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }

  const seen = new Set<string>()
  const keys: string[] = []

  for (const item of value) {
    if (typeof item !== 'string' || item === '' || seen.has(item)) {
      continue
    }
    seen.add(item)
    keys.push(item)
  }

  return keys
}

/**
 * 只做**结构提取**：operationId 去重与稳定排序是对外契约的决定，由 `auth` 在提交前统一做。
 */
export function extractPermissionCatalog(openApiSpec: unknown): PermissionCatalog {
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
        permissions: readPermissionKeys(operation['x-permissions']),
      })
    }
  }

  return { operations }
}
