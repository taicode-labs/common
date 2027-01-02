// 响应信封约定（设计 §5.1）：`{ data, status, message }` 三段式 + `200/400/500` 映射。
//
// 与 `./query.js` 同属「接口长什么样」，因此同样不在 `core` 里。

import { z } from 'zod'

import type { ZodEnum, ZodType } from 'zod'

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

/**
 * 路由 `response` 段的成套声明：`200` 固定 `SUCCESS`，`400` / `500` 用调用方给的枚举。
 */
export function createResponseSchema<T extends ZodType, S extends ZodEnum, E extends ZodEnum>(t: T, u: S, e: E) {
  return {
    '200': responseDataSchema(t, z.enum(['SUCCESS'])),
    '400': responseDataSchema(z.null(), u),
    '500': responseDataSchema(z.null(), e),
  }
}