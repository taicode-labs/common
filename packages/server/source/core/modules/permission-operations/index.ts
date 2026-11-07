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
 * ## `x-permissions` 是角色 key 数组，不是角色声明对象
 *
 * 「这条操作应该授予哪些角色」随路由走：业务在 `routerSchema({ permissions })` 里写
 * **角色 key 数组**，框架把它映射成 OpenAPI operation 的 vendor 扩展 `x-permissions`
 * （`@fastify/swagger` 会原样保留 `x-` 前缀字段）：
 *
 * ```ts
 * routerSchema({
 *   operationId: 'getCurrentUser',
 *   // …
 *   permissions: ['account.basic'],
 * })
 * ```
 *
 * ## 为什么角色元数据不在这份文档里（旧写法被删的理由）
 *
 * 这里曾经从 `x-permissions` 里同时提取 `roles`（角色元数据，含固定 UUID）与 `grants`
 * （roleId 引用），汇总成过 `{ operations, roles }` 的目录。删掉的理由：
 *
 * 1. **同一角色的元数据被复制到每条引用它的路由上**——改名字要改 N 处，漏改一处就是
 *    「同名角色两个描述」；而权限中心按 key 幂等写入，最终谁覆盖谁取决于路由注册顺序。
 * 2. **UUID 属于权限中心分配的身份，不是声明方的输入**——让路由里写死固定 UUID，等于把
 *    中心侧实现细节复制进每个仓，仓与仓之间也无法协商同一个角色。
 *
 * 现在元数据由 `defineServer({ permissions: { roles } })` 声明一次（类型见
 * `core/types.ts` 的 `PermissionRoleDefinition`），与操作目录一起上报；本模块只负责从文档
 * 里取**操作清单 + 每条的 key 引用**。这也让「读文档就能知道一条操作要什么角色」仍然成立：
 * key 就是引用，元数据只是它的定义。
 *
 * ## 单位与归一规则
 *
 * - 缺 `operationId` 的条目（如 `parameters` / vendor 扩展）**跳过**；
 * - 缺 `paths` / 空文档 → `{ operations: [] }`；
 * - `summary` / `description` / `tags` 缺省分别归一为 `''` / `''` / `[]` ；
 *   （正常路径下不会发生：core 的 schema 守卫已在注册期强制四项齐全。）
 * - `x-permissions` **不是数组**时按「没有权限声明」处理（`[]`）——包括旧的对象形状，
 *   以及任何手写/第三方生成的文档。**不抛错**：目录上报失败会连累整个服务启动，而这里
 *   能得到的信息已经足够（「这条操作不自动绑定角色」）。
 * - 数组内的空串 / 非字符串被丢弃，重复 key **保序去重**（首次出现的位置胜出）。
 *   去重做在这里而不是留给消费方：一份目录里的 key 重复只会让下游做无意义的两遍绑定。
 */

/** 单条权限操作（对齐 account `POST /permission/operation/register` 的 `operations` 元素） */
export interface PermissionOperation {
  operation: string
  summary: string
  description: string
  tags: string[]
  /** 该操作要求的角色 key（`x-permissions`）；空 = 不自动绑定（只有管理员能调） */
  permissions: string[]
}

/** 从 OpenAPI 文档提取出的操作目录（**只含操作**；角色元数据来自 `defineServer({ permissions })`） */
export interface PermissionCatalog {
  operations: PermissionOperation[]
}

/** OpenAPI 操作对象的最小形状（只取提取所需字段） */
interface OpenApiOperationLike {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
  'x-permissions'?: unknown
}

/** OpenAPI 文档的最小形状（只取 `paths`） */
interface OpenApiSpecLike {
  paths?: Record<string, Record<string, OpenApiOperationLike | undefined> | undefined>
}

/**
 * 把未知形态的 `x-permissions` 归一成角色 key 数组。
 *
 * 只接受**数组**：旧的对象形状（`{ roles, grants }`）在这里自然退化为空——它已经是过去式，
 * 兼容它只会让「还没迁移的路由」看起来一切正常。
 */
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
 * 提取权限目录（**只有操作**）。
 *
 * 不在这里去重 operationId / 排序：那是「目录对外契约」的决定（首次胜出 + 稳定排序），
 * 由 `auth` 在提交前统一做；本函数只做**结构提取**，让「文档里有什么」可以被独立断言。
 */
export function extractPermissionCatalog(openApiSpec: unknown): PermissionCatalog {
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
        permissions: readPermissionKeys(operation['x-permissions']),
      })
    }
  }

  return { operations }
}

/** 只提取操作数组（`extractPermissionCatalog` 的便捷形态；两者是同一份实现） */
export function extractPermissionOperations(openApiSpec: unknown): PermissionOperation[] {
  return extractPermissionCatalog(openApiSpec).operations
}
