// core `schema` 的路由声明契约：`routerSchema` 与它带来的权限类型。
//
// 它必须待在 `core` 里，因为它是 `installRouteSchemaGuard` 的对偶——
// 守卫强制每条路由带 `x-permissions`，而**只有 `routerSchema` 会产出这个字段**。
// 把生产者挪出 `core`，守卫就变成「只提要求、不提供手段」。
//
// 与「接口形状约定」（`source/schema/`）的区别：那边是业务可以不用的省事工厂，
// 这边是**框架契约的一部分**，绕开它就只能自己手写 `x-permissions` 且承担守卫报错。

import type { FastifySchema } from 'fastify'

interface RouterSchema extends FastifySchema {
  tags: string[]
  summary: string
  operationId: string
  description: string
}

/**
 * 路由 schema 类型注册表（给业务仓做模块扩展）。
 *
 * 业务可 `declare module '@taicode/common-server'` 覆盖 `permissions` 的元素类型，
 * 例如收窄为本仓的角色 key 联合类型；未扩展时默认 `string`。
 */
// Declaration-merge hook: downstream services augment this interface with their role-key union.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouterSchemaTypeRegistry {}

/** common 内置的基础权限 key（始终并入 RouterPermissionItem） */
export type BuiltInPermissionKey = 'public' | 'service' | 'banned' | 'frozen'

type ExtendedPermissionItem = RouterSchemaTypeRegistry extends { permissions: infer Permission extends string }
  ? Permission
  : (string & {})

export type RouterPermissionItem = BuiltInPermissionKey | ExtendedPermissionItem

/**
 * 业务在 `routerSchema` 里写的权限声明：**角色 key 数组**（映射成 OpenAPI vendor 扩展 `x-permissions`）。
 *
 * 只写 key（命名空间字符串，如 `account.basic`），不写角色元数据——元数据是服务级事实，
 * 由 `defineServer({ permissions: { roles } })` 声明一次，理由见 `core/types.ts` 的
 * `PermissionRoleDefinition`。
 */
export type RouterPermission = readonly RouterPermissionItem[]

/** `routerSchema` 的入参：标准元信息 + 必填的权限声明（可为空数组） */
interface RouterSchemaInput extends RouterSchema {
  permissions: RouterPermission
}

/**
 * 路由 schema 工厂：**四项元信息全部必填**，不留默认值。
 *
 * `operationId` / `summary` / `description` / `tags` 是权限目录与文档可读性的下限，
 * core 的 `installRouteSchemaGuard` 会对运行时缺失逐项报错；这里在类型层面就要求写全，
 * 避免「先给个默认值让它跑起来，回头再补」——补是不会发生的。
 *
 * ## 权限声明为什么是「角色 key 数组」
 *
 * 一条路由要回答的只有一件事——**谁能调**，所以元素是角色 key，权限中心按 key 解析 / 创建
 * 角色后写绑定。它与 `config.accessControls` 的粒度对齐：一个描述「要不要登录」，
 * 一个描述「谁能调」，读路由声明就能读懂整条策略。
 *
 * ## 为什么角色元数据不在路由上（旧写法被删的理由）
 *
 * 这里曾经是 `permissions: { roles, grants }`：`roles` 声明角色元数据（含固定 UUID）、
 * `grants` 引用 roleId。两个问题都不是风格问题：
 *
 * 1. **同一角色的元数据会被复制到每条引用它的路由上** —— 改名字要改 N 处，漏改一处就是
 *    「同名角色两个描述」，而权限中心按 key 幂等写入，最终谁覆盖谁取决于注册顺序；
 * 2. **UUID 是权限中心分配的身份，不是声明方的输入** —— 让路由里写死固定 UUID，等于把
 *    中心侧实现细节复制进每个仓，仓与仓之间也无法协商同一个角色。
 *
 * 现在元数据搬到 `defineServer` 的 `permissions` 槽位（声明一次），路由上只留 key 引用。
 *
 * ## 为什么映射成 `x-permissions`
 *
 * 权限目录的唯一来源是 OpenAPI 文档（`extractPermissionOperations` 直接读文档）。`@fastify/swagger`
 * 只把 schema 里 `x-` 前缀的字段原样带进 operation 对象，所以这里显式改名——业务不必知道
 * 这个细节，也不必自己拼 vendor 扩展。反过来，如果权限声明只放在路由 `config` 里，就得在框架里
 * 再加一条「从 `app.routes` 收集再和文档合并」的路径，两份来源必然漂移。
 */
export function routerSchema<T extends RouterSchemaInput>(
  schema: T & RouterSchemaInput,
): Omit<T, 'permissions'> & RouterSchema & { 'x-permissions': string[] } {
  // 验证必需字段
  if (!schema.operationId) {
    throw new Error('routerSchema requires operationId')
  }

  const { permissions, ...rest } = schema
  // 拷贝成普通数组：声明的 `readonly string[]` 不应把只读性带进 OpenAPI 文档对象，
  // 也避免调用方之后改自己的数组时悄悄改变已生成的 schema。
  const result = { ...rest, 'x-permissions': [...permissions] as string[] }
  // `Omit<T, 'permissions'>` 与剩余字段在运行时一一对应，但 TS 无法从对象展开推出 T 去掉一个键的形状
  return result as unknown as Omit<T, 'permissions'> & RouterSchema & { 'x-permissions': string[] }
}