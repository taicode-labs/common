import { z, ZodEnum, ZodType } from 'zod'
import type { FastifySchema } from 'fastify'

/**
 * 分页查询参数 Schema
 * 用于定义分页查询时的页面大小和页面索引
 * @private
 */
function _pagingSchema() {
  return z.object({
    size: z.number().max(100).describe('每页数据量，最大100条'),
    index: z.number().min(1).describe('页面索引，从1开始')
  })
}

/**
 * 排序查询参数 Schema
 * 用于定义排序条件，支持多字段排序
 * @private
 * @param t - 排序字段的枚举类型
 */
function _sortSchema<T extends ZodEnum>(t: T) {
  return z.array(z.object({
    key: t.describe('排序字段'),
    order: z.enum(['ASC', 'DESC']).describe('排序方向：ASC-升序，DESC-降序')
  }))
}

/**
 * 标准查询请求体 Schema
 * 用于定义包含过滤条件、分页参数和排序条件的查询请求
 * @param f - 过滤条件的类型
 * @param e - 排序字段的枚举类型（可选）
 * @returns 查询请求体的 Schema
 */
export function queryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E) {
  return z.object({
    filter: f.describe('过滤条件'),
    paging: _pagingSchema().describe('分页参数'),
    sort: e ? _sortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
  })
}

/**
 * 查询结果 Schema
 * 用于定义分页查询的返回结果结构
 * @param t - 数据项的类型
 * @returns 包含总数和数据列表的 Schema
 */
export function queryResultSchema<T extends ZodType>(t: T) {
  return z.object({
    total: z.number().describe('数据总数'),
    list: z.array(t).describe('数据列表')
  })
}

/**
 * 列表查询参数 Schema
 * 一次性列出全部数据
 * @returns 列表查询参数的 Schema
 */
export function listParamsSchema() {
  return z.undefined().nullable()
}

/**
 * 列表结果 Schema
 * 用于定义列表查询的返回结果结构（与 queryResultSchema 功能相同）
 * @param t - 数据项的类型
 * @returns 包含总数和数据列表的 Schema
 */
export function listResultSchema<T extends ZodType>(t: T) {
  return z.object({
    total: z.number().describe('数据总数'),
    list: z.array(t).describe('数据列表')
  })
}

/**
 * 指定时间范围查询请求体 Schema
 * 用于定义包含过滤条件、时间范围和排序条件的查询请求（不包含分页）
 * @param f - 过滤条件的类型
 * @param e - 排序字段的枚举类型（可选）
 * @returns 范围查询请求体的 Schema
 */
export function rangeQueryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E) {
  return z.object({
    filter: f.describe('过滤条件'),
    sort: e ? _sortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
    range: z.tuple([z.iso.datetime(), z.iso.datetime()]).describe('时间范围，格式为 [开始时间, 结束时间]'),
  })
}

/**
 * 范围查询结果 Schema
 * 用于定义范围查询的返回结果结构
 * @param t - 数据项的类型
 * @returns 包含时间点和数据的数组 Schema
 */
export function rangeQueryResultSchema<T extends ZodType>(t: T) {
  return z.array(z.object({
    data: t,
    time: z.iso.datetime().describe('时间点'),
  }))
}

/**
 * 统计查询参数 Schema
 * 用于定义统计查询的请求参数
 * @param f - 过滤条件的类型
 * @param e - 排序字段的枚举类型（可选）
 * @returns 统计查询参数的 Schema
 */
export function statisticQueryParamsSchema<F extends ZodType>(f: F) {
  return z.object({
    filter: f.describe('过滤条件'),
    step: z.enum(['minute', 'hour', 'day', 'week', 'month', 'year']).describe('统计粒度'),
    range: z.tuple([z.iso.datetime(), z.iso.datetime()]).describe('时间范围，格式为 [开始时间, 结束时间]'),
  })
}

/**
 * 统计查询结果 Schema
 * 用于定义统计查询的返回结果结构
 * @param t - 数据项的类型
 * @returns 包含时间点和数据的数组 Schema
 */
export function statisticQueryResultSchema<T extends ZodType>(t: T) {
  return z.array(z.object({
    data: t,
    time: z.iso.datetime().describe('时间点'),
  }))
}

/**
 * 模糊查询请求体 Schema
 * 用于定义包含模糊搜索关键词、时间范围和排序条件的查询请求
 * @param f - 过滤条件的类型（此处为字符串类型，用作搜索关键词）
 * @param e - 排序字段的枚举类型（可选）
 * @returns 模糊查询请求体的 Schema
 */
export function fuzzQueryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E) {
  return z.object({
    filter: f.describe('模糊搜索关键词，长度1-50字符'),
    paging: _pagingSchema().describe('分页参数'),
    sort: e ? _sortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
  })
}

/**
 * 模糊查询结果 Schema
 * 用于定义模糊查询的返回结果结构
 * @param t - 数据项的类型
 * @returns 包含总数和数据列表的 Schema
 */
export function fuzzQueryResultSchema<T extends ZodType>(t: T) {
  return z.object({
    total: z.number().describe('数据总数'),
    list: z.array(t).describe('数据列表')
  })
}


/**
 * 标准响应数据内容 Schema
 * 用于定义统一的 API 响应结构
 * @param t - 响应数据的类型
 * @param s - 状态码的枚举类型
 * @returns 标准响应的 Schema
 */
export function responseDataSchema<T extends ZodType, S extends ZodEnum>(t: T, s: S) {
  return z.object({
    data: t.describe('响应数据'),
    status: s.describe('响应状态码'),
    message: z.string().describe('响应消息'),
  })
}

export function responseSchema<T extends ZodType, S extends ZodEnum, E extends ZodEnum>(t: T, u: S, e: E) {
  return {
    '200': responseDataSchema(t, z.enum(['SUCCESS'])),
    '400': responseDataSchema(z.null(), u),
    '500': responseDataSchema(z.null(), e),
  }
}

interface RouterSchema extends FastifySchema {
  tags: string[]
  summary: string
  operationId: string
  description: string
}

/**
 * 路由 schema 类型注册表（给业务仓做模块扩展）。
 *
 * 业务可 `declare module '@taicode/common-server'` 覆盖 `permission` 的元素类型，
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
