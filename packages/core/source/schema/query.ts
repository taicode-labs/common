// API 形状约定（设计 §5.1）：查询 / 列表 / 统计 / 模糊检索的请求与结果结构。
//
// 这里**没有 Fastify**，只有 zod：这些工厂描述的是「接口长什么样」，不是「框架怎么跑」。
// 因此它们不属于 `core`（`core` 是框架拥有、不可替换的运行时机制），而是可以被业务仓
// 自由取舍的约定——用得上就用，用不上直接写自己的 zod schema 也不会破坏任何东西。

import { z } from 'zod'

import type { ZodEnum, ZodType } from 'zod'

/**
 * 分页查询参数 Schema
 * 用于定义分页查询时的页面大小和页面索引
 */
export function createPagingSchema() {
  return z.object({
    size: z.number().max(100).describe('每页数据量，最大100条'),
    index: z.number().min(1).describe('页面索引，从1开始')
  })
}

/**
 * 排序查询参数 Schema
 * 用于定义排序条件，支持多字段排序
 * @param t - 排序字段的枚举类型
 */
export function createSortSchema<T extends ZodEnum>(t: T) {
  return z.array(z.object({
    key: t.describe('排序字段'),
    order: z.enum(['ASC', 'DESC']).describe('排序方向：ASC-升序，DESC-降序')
  }))
}

/** `createQueryParamsSchema` 的接口形状选项 */
export interface QueryParamsSchemaOptions {
  /**
   * `sort` 是否允许省略，默认 `required`。
   *
   * 服务端本身对 `sort` 缺失有默认排序时（例如固定按 `createdTime desc`），把「不传 sort」
   * 判成 400 只会逼调用方写无意义的空数组——这种接口用 `optional`。
   */
  sort?: 'required' | 'optional'
}

/**
 * 标准查询请求体 Schema
 * 用于定义包含过滤条件、分页参数和排序条件的查询请求
 * @param f - 过滤条件的类型
 * @param e - 排序字段的枚举类型（可选）
 * @param options - 接口形状选项（`sort` 是否可省略）
 * @returns 查询请求体的 Schema
 */
export function createQueryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E, options: QueryParamsSchemaOptions = {}) {
  const sort = e
    ? options.sort === 'optional' ? createSortSchema(e).optional() : createSortSchema(e)
    : z.undefined().optional()

  return z.object({
    filter: f.describe('过滤条件'),
    paging: createPagingSchema().describe('分页参数'),
    sort: sort.describe('排序条件'),
  })
}

/**
 * 查询结果 Schema
 * 用于定义分页查询的返回结果结构。
 *
 * `total` 必须是精确总数：数据量大到 `count` 不可接受的集合不要用这个工厂，
 * 改用 `createCursorQueryParamsSchema` + `createCursorQueryResultSchema`（不返回 `total`）。
 * 不要用 `-1`、`null` 之类的哨兵值表达「总数未知」——那会让调用方无法区分
 * 「真的没有数据」和「没数」。
 * @param t - 数据项的类型
 * @returns 包含总数和数据列表的 Schema
 */
export function createQueryResultSchema<T extends ZodType>(t: T) {
  return z.object({
    total: z.number().describe('数据总数'),
    list: z.array(t).describe('数据列表')
  })
}

/**
 * 游标分页参数 Schema
 *
 * 用于数据量庞大、无法承受 `count` 的集合。调用方不传 `cursor` 表示加载第一批，
 * 之后原样回传上一批结果里的 `next`。
 */
export function createCursorPagingSchema() {
  return z.object({
    size: z.number().min(1).max(100).describe('每次加载的数据量，1-100 条'),
    cursor: z.string().min(1).optional().describe('上一批返回的 next；首次加载省略')
  })
}

/**
 * 游标查询请求体 Schema
 *
 * 返回契约为 `createCursorQueryResultSchema`；请求里没有页码，返回里没有 `total`。
 * 由服务端用稳定排序（含唯一 tie-breaker）保证批次之间不重不漏。
 */
export function createCursorQueryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E) {
  // 排序决定游标语义，一律允许省略：服务端必须自带稳定的默认排序（含唯一 tie-breaker）。
  const sort = e ? createSortSchema(e).optional() : z.undefined().optional()

  return z.object({
    filter: f.describe('过滤条件'),
    paging: createCursorPagingSchema().describe('游标分页参数'),
    sort: sort.describe('排序条件；省略时由服务端固定稳定排序')
  })
}

/**
 * 游标查询结果 Schema
 *
 * 不提供 `total`：需要精确总数的集合必须继续使用 `createQueryResultSchema`。
 * `next` 就是下一批游标：为 `null` 表示已经到底，调用方不得再请求下一批。
 * 只保留这一个字段，避免 `hasMore` + `cursor` 两个来源出现不一致。
 */
export function createCursorQueryResultSchema<T extends ZodType>(t: T) {
  return z.object({
    list: z.array(t).describe('本批数据列表'),
    next: z.string().nullable().describe('下一批的游标；null 表示已经到底')
  })
}

/**
 * 列表查询参数 Schema
 * 一次性列出全部数据
 * @returns 列表查询参数的 Schema
 */
export function createListParamsSchema() {
  return z.undefined().nullable()
}

/**
 * 列表结果 Schema
 * 用于定义列表查询的返回结果结构（与 createQueryResultSchema 功能相同）
 * @param t - 数据项的类型
 * @returns 包含总数和数据列表的 Schema
 */
export function createListResultSchema<T extends ZodType>(t: T) {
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
export function createRangeQueryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E) {
  return z.object({
    filter: f.describe('过滤条件'),
    sort: e ? createSortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
    range: z.tuple([z.iso.datetime(), z.iso.datetime()]).describe('时间范围，格式为 [开始时间, 结束时间]'),
  })
}

/**
 * 范围查询结果 Schema
 * 用于定义范围查询的返回结果结构
 * @param t - 数据项的类型
 * @returns 包含时间点和数据的数组 Schema
 */
export function createRangeQueryResultSchema<T extends ZodType>(t: T) {
  return z.array(z.object({
    data: t,
    time: z.iso.datetime().describe('时间点'),
  }))
}

/**
 * 统计查询参数 Schema
 * 用于定义统计查询的请求参数
 * @param f - 过滤条件的类型
 * @returns 统计查询参数的 Schema
 */
export function createStatisticQueryParamsSchema<F extends ZodType>(f: F) {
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
export function createStatisticQueryResultSchema<T extends ZodType>(t: T) {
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
export function createFuzzyQueryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E) {
  return z.object({
    filter: f.describe('模糊搜索关键词，长度1-50字符'),
    paging: createPagingSchema().describe('分页参数'),
    sort: e ? createSortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
  })
}

/**
 * 模糊查询结果 Schema
 * 用于定义模糊查询的返回结果结构
 * @param t - 数据项的类型
 * @returns 包含总数和数据列表的 Schema
 */
export function createFuzzyQueryResultSchema<T extends ZodType>(t: T) {
  return z.object({
    total: z.number().describe('数据总数'),
    list: z.array(t).describe('数据列表')
  })
}
