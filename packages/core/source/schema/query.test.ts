import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createCursorQueryParamsSchema, createCursorQueryResultSchema, createQueryParamsSchema } from './query.js'

const filterSchema = z.object({ name: z.string().optional() })
const sortEnum = z.enum(['createdTime', 'name'])
const baseRequest = { filter: {}, paging: { size: 20, index: 1 } }

describe('createQueryParamsSchema', () => {
  it('默认要求 sort（保持既有接口契约）', () => {
    expect(createQueryParamsSchema(filterSchema, sortEnum).safeParse(baseRequest).success).toBe(false)
  })

  it('sort: optional 允许省略，也接受显式排序', () => {
    const schema = createQueryParamsSchema(filterSchema, sortEnum, { sort: 'optional' })

    expect(schema.safeParse(baseRequest).success).toBe(true)
    expect(schema.safeParse({ ...baseRequest, sort: [{ key: 'name', order: 'ASC' }] }).success).toBe(true)
  })

  it('没有排序枚举时 sort 只能为空', () => {
    const schema = createQueryParamsSchema(filterSchema)

    expect(schema.safeParse(baseRequest).success).toBe(true)
    expect(schema.safeParse({ ...baseRequest, sort: [{ key: 'name', order: 'ASC' }] }).success).toBe(false)
  })
})

describe('createCursorQueryParamsSchema', () => {
  it('首次加载可省略 cursor，继续加载时携带上一批的 next', () => {
    const schema = createCursorQueryParamsSchema(filterSchema, sortEnum)

    expect(schema.safeParse({ filter: {}, paging: { size: 20 } }).success).toBe(true)
    expect(schema.safeParse({ filter: {}, paging: { size: 20, cursor: 'next-page' } }).success).toBe(true)
  })

  it('cursor 不能是空字符串，size 仍受 100 上限约束', () => {
    const schema = createCursorQueryParamsSchema(filterSchema)

    expect(schema.safeParse({ filter: {}, paging: { size: 20, cursor: '' } }).success).toBe(false)
    expect(schema.safeParse({ filter: {}, paging: { size: 101 } }).success).toBe(false)
    expect(schema.safeParse({ filter: {}, paging: { size: 0 } }).success).toBe(false)
  })
})

describe('createCursorQueryResultSchema', () => {
  const schema = createCursorQueryResultSchema(filterSchema)

  it('返回本批数据与 nullable next，不包含 total', () => {
    expect(schema.safeParse({ list: [{ name: 'a' }], next: 'next-page' }).success).toBe(true)
    expect(schema.safeParse({ list: [], next: null }).success).toBe(true)
    expect(schema.parse({ total: 0, list: [], next: null })).not.toHaveProperty('total')
  })
})
