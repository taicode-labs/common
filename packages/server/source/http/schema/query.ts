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
export function pagingSchema() {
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
export function sortSchema<T extends ZodEnum>(t: T) {
  return z.array(z.object({
    key: t.describe('排序字段'),
    order: z.enum(['ASC', 'DESC']).describe('排序方向：ASC-升序，DESC-降序')
  }))
}

/** `queryParamsSchema` 的接口形状选项 */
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
export function queryParamsSchema<F extends ZodType, E extends ZodEnum>(f: F, e?: E, options: QueryParamsSchemaOptions = {}) {
  const sort = e
    ? options.sort === 'optional' ? sortSchema(e).optional() : sortSchema(e)
    : z.undefined().optional()

  return z.object({
    filter: f.describe('过滤条件'),
    paging: pagingSchema().describe('分页参数'),
    sort: sort.describe('排序条件'),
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
    sort: e ? sortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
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
    paging: pagingSchema().describe('分页参数'),
    sort: e ? sortSchema(e).describe('排序条件') : z.undefined().optional().describe('排序条件'),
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