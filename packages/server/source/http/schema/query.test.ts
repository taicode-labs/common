import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { queryParamsSchema } from './query.js'

const filterSchema = z.object({ name: z.string().optional() })
const sortEnum = z.enum(['createdTime', 'name'])
const baseRequest = { filter: {}, paging: { size: 20, index: 1 } }

describe('queryParamsSchema', () => {
  it('默认要求 sort（保持既有接口契约）', () => {
    expect(queryParamsSchema(filterSchema, sortEnum).safeParse(baseRequest).success).toBe(false)
  })

  it('sort: optional 允许省略，也接受显式排序', () => {
    const schema = queryParamsSchema(filterSchema, sortEnum, { sort: 'optional' })

    expect(schema.safeParse(baseRequest).success).toBe(true)
    expect(schema.safeParse({ ...baseRequest, sort: [{ key: 'name', order: 'ASC' }] }).success).toBe(true)
  })

  it('没有排序枚举时 sort 只能为空', () => {
    const schema = queryParamsSchema(filterSchema)

    expect(schema.safeParse(baseRequest).success).toBe(true)
    expect(schema.safeParse({ ...baseRequest, sort: [{ key: 'name', order: 'ASC' }] }).success).toBe(false)
  })
})