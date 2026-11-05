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
 * ## 角色声明也在这份文档里（`x-permission`）
 *
 * 「这条操作应该授予哪些标准角色」同样随路由走：业务在 `routerSchema({ permission })` 里声明，
 * 框架把它映射成 OpenAPI operation 的 vendor 扩展 `x-permission`（`@fastify/swagger` 会原样
 * 保留 `x-` 前缀字段）。因此角色声明与操作目录**共用同一份唯一真源**，不需要第二套清单。
 *
 * 形状：
 *
 * ```ts
 * routerSchema({
 *   operationId: 'getRelease',
 *   // …
 *   permission: {
 *     roles: [{ id: RELEASE_BASE_ROLE.id, name: '版本基本权限', description: '…', global: true }],
 *     grants: [RELEASE_BASE_ROLE.id],
 *   },
 * })
 * ```
 *
 * - `roles`：**服务级**角色声明，同一声明重复出现无妨（按 `id` 去重，后者覆盖前者）；
 * - `grants`：**操作级**引用，写 roleId；空/缺省 = 这条操作不自动绑定任何角色（只有管理员能调）。
 *
 * 目录元素形状（`{ operation, summary?, description?, tags? }`）与各仓原自写实现一致：
 *
 * - 缺 `operationId` 的条目（如 `parameters` / vendor 扩展）**跳过**；
 * - 缺 `paths` / 空文档 → 返回 `[]`；
 * - `summary` / `description` / `tags` 缺省分别归一为 `''` / `''` / `[]`。
 *   （正常路径下不会发生：core 的 schema 守卫已在注册期强制四项齐全。）
 */

/** 一条标准角色声明（roleId 固定 UUID，由声明方提供；account 侧按 id 幂等 upsert） */
export interface PermissionRoleDeclaration {
  /** 角色唯一标识（固定 UUID，一旦分配永不复用） */
  id: string
  /** 角色名称（与 account 侧 `PermissionRole.name` 对齐） */
  name: string
  /** 角色描述 */
  description: string
  /** 是否全局角色（对所有用户自动生效） */
  global: boolean
}

/** 路由 schema 里的权限声明（映射到 OpenAPI 的 `x-permission`） */
export interface PermissionDeclaration {
  /** 本服务声明的标准角色（按 id 去重） */
  roles?: readonly PermissionRoleDeclaration[]
  /** 本操作授予的 roleId（引用 `roles` 或权限中心已存在的角色） */
  grants?: readonly string[]
}

/** 单条权限操作（对齐 account `POST /permission/operation/register` 的 `operations` 元素） */
export interface PermissionOperation {
  operation: string
  summary: string
  description: string
  tags: string[]
  /** 该操作应授予的 roleId（`x-permission.grants`）；空 = 不自动绑定 */
  roles: string[]
}

/** 从 OpenAPI 文档提取出的完整目录：操作 + 角色声明 */
export interface PermissionCatalog {
  operations: PermissionOperation[]
  roles: PermissionRoleDeclaration[]
}

/** OpenAPI 操作对象的最小形状（只取提取所需字段） */
interface OpenApiOperationLike {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
  'x-permission'?: PermissionDeclaration
}

/** OpenAPI 文档的最小形状（只取 `paths`） */
interface OpenApiSpecLike {
  paths?: Record<string, Record<string, OpenApiOperationLike | undefined> | undefined>
}

/** 安全地读一个未知形态的 `x-permission`：只取结构上成立的字段，其余丢弃 */
function readPermissionDeclaration(value: unknown): PermissionDeclaration {
  const declaration = (value ?? {}) as Partial<PermissionDeclaration>
  return {
    roles: Array.isArray(declaration.roles) ? declaration.roles : undefined,
    grants: Array.isArray(declaration.grants) ? declaration.grants : undefined,
  }
}

/**
 * 提取权限目录（操作 + 角色声明）。
 *
 * 角色按 `id` 去重：同一 roleId 在不同路由上重复声明是**正常**的（复制粘贴不会立刻出错），
 * 后出现的定义覆盖先出现的——与 account 侧「按 id upsert」的语义一致。
 */
export function extractPermissionCatalog(openApiSpec: unknown): PermissionCatalog {
  // 出 spec 路径拿到的文档是未知形态；只按结构取字段，缺什么就跳过什么
  const spec = (openApiSpec ?? {}) as OpenApiSpecLike
  const operations: PermissionOperation[] = []
  const roles = new Map<string, PermissionRoleDeclaration>()

  for (const pathItem of Object.values(spec.paths ?? {})) {
    for (const operation of Object.values(pathItem ?? {})) {
      if (!operation?.operationId) {
        continue
      }

      const permission = readPermissionDeclaration(operation['x-permission'])

      for (const role of permission.roles ?? []) {
        if (role && typeof role.id === 'string' && role.id) {
          roles.set(role.id, {
            id: role.id,
            name: typeof role.name === 'string' ? role.name : '',
            description: typeof role.description === 'string' ? role.description : '',
            global: role.global === true,
          })
        }
      }

      operations.push({
        operation: operation.operationId,
        summary: operation.summary ?? '',
        description: operation.description ?? '',
        tags: operation.tags ?? [],
        roles: (permission.grants ?? []).filter(
          (roleId): roleId is string => typeof roleId === 'string' && roleId !== '',
        ),
      })
    }
  }

  return { operations, roles: [...roles.values()] }
}

/**
 * 只提取操作（不含服务级角色声明）——保留给只关心「有哪些操作」的调用方。
 *
 * 需要连角色声明一起拿的时候用 `extractPermissionCatalog`。
 */
export function extractPermissionOperations(openApiSpec: unknown): PermissionOperation[] {
  return extractPermissionCatalog(openApiSpec).operations
}
