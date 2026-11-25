import { describe, expect, it } from 'vitest'

import { defineSearch, searchField } from './search.js'
import { serializeQuery } from './url.js'

import type { SearchOf } from './search.js'

function expectType<T>(value: T): void { void value }

const params = (input: string): URLSearchParams => new URLSearchParams(input)

const listSchema = defineSearch({
  page: searchField.number({ default: 1, integer: true, min: 1 }),
  size: searchField.number({ default: 20, integer: true, min: 1, max: 100 }),
  keyword: searchField.string({ optional: true, trim: true }),
  status: searchField.enum(['all', 'enabled', 'disabled'] as const, { default: 'all' }),
  tags: searchField.list(searchField.string(), { default: [] }),
  active: searchField.boolean({ optional: true }),
})

describe('parse', () => {
  it('缺省键与未知键：有默认值取默认值，optional 取 undefined，未知键丢弃', () => {
    const result = listSchema.parse(params('unknown=1&page=2'))

    expect(result).toEqual({
      page: 2,
      size: 20,
      keyword: undefined,
      status: 'all',
      tags: [],
      active: undefined,
    })
    expect('keyword' in result).toBe(true)
    expect('unknown' in result).toBe(false)
  })

  it('必填字段缺失时报出字段名', () => {
    const schema = defineSearch({ keyword: searchField.string() })
    expect(() => schema.parse(params(''))).toThrow('[web] search 缺少必填字段 "keyword"')
  })

  it('非 list 字段出现多个同名值时失败', () => {
    expect(() => listSchema.parse(params('page=1&page=2'))).toThrow('searchField.number 不接受同名参数出现多次')
  })

  it('list 字段按重复键收集并保持顺序', () => {
    expect(listSchema.parse(params('tags=a&tags=b')).tags).toEqual(['a', 'b'])
  })

  it('string：trim 与 allowed', () => {
    const schema = defineSearch({
      keyword: searchField.string({ trim: true, allowed: ['任务', '通知'] }),
    })

    expect(schema.parse(params('keyword=%20%E4%BB%BB%E5%8A%A1%20')).keyword).toBe('任务')
    expect(() => schema.parse(params('keyword=other'))).toThrow('不在允许范围')
  })

  it('number：空串 / 非数字 / 小数 / 越界分别报错', () => {
    expect(() => listSchema.parse(params('page='))).toThrow('值不能为空')
    expect(() => listSchema.parse(params('page=abc'))).toThrow('不是数字')
    expect(() => listSchema.parse(params('page=1.5'))).toThrow('不是整数')
    expect(() => listSchema.parse(params('size=0'))).toThrow('小于下限 1')
    expect(() => listSchema.parse(params('size=101'))).toThrow('大于上限 100')
    expect(listSchema.parse(params('page=3')).page).toBe(3)
  })

  it('boolean 只接受 true / false', () => {
    expect(listSchema.parse(params('active=true')).active).toBe(true)
    expect(listSchema.parse(params('active=false')).active).toBe(false)
    expect(() => listSchema.parse(params('active=1'))).toThrow('只能是 true / false')
  })

  it('enum 只接受声明过的值', () => {
    expect(listSchema.parse(params('status=enabled')).status).toBe('enabled')
    expect(() => listSchema.parse(params('status=unknown'))).toThrow('不在可选范围')
  })

  it('解析失败的错误信息带字段名并保留 cause', () => {
    try {
      listSchema.parse(params('page=abc'))
      throw new Error('应当抛错')
    } catch (cause) {
      expect(cause).toBeInstanceOf(Error)
      const error = cause as Error
      expect(error.message).toBe('[web] search 字段 "page" 解析失败：值 "abc" 不是数字')
      expect(error.cause).toBeInstanceOf(Error)
    }
  })

  it('default 与 optional 同时出现时定义即报错', () => {
    expect(() => defineSearch({ page: searchField.number({ default: 1, optional: true }) }))
      .toThrow('default 与 optional 只能二选一')
  })
})

describe('serialize', () => {
  it('跳过 undefined / null，也跳过与默认值相同的字段', () => {
    expect(listSchema.serialize({
      page: 1,
      size: 20,
      keyword: undefined,
      status: 'all',
      tags: [],
      active: null as unknown as boolean,
    })).toEqual({})
  })

  it('按字段声明顺序输出，值统一成字符串，数组交给通用序列化展开', () => {
    expect(listSchema.serialize({
      page: 2,
      size: 50,
      keyword: '任务',
      status: 'enabled',
      tags: ['a', 'b'],
      active: true,
    })).toEqual({
      page: '2',
      size: '50',
      keyword: '任务',
      status: 'enabled',
      tags: ['a', 'b'],
      active: 'true',
    })
  })

  it('与 parse 互为逆运算', () => {
    const search = listSchema.parse(params('page=3&size=50&keyword=%E4%BB%BB%E5%8A%A1&status=enabled&tags=a&tags=b&active=true'))
    const query = serializeQuery(listSchema.serialize(search))

    expect(listSchema.parse(params(query))).toEqual(search)
  })

  it('list 字段经通用序列化后是重复键', () => {
    const schema = defineSearch({ tags: searchField.list(searchField.number()) })
    expect(serializeQuery(schema.serialize({ tags: [1, 2] }))).toBe('tags=1&tags=2')
  })

  it('序列化值不合法时错误信息带字段名', () => {
    const schema = defineSearch({
      page: searchField.number({
        optional: true,
      }),
    })
    Object.assign(schema.fields.page as object, {
      serialize: () => { throw new Error('坏值') },
    })

    expect(() => schema.serialize({ page: 1 })).toThrow('[web] search 字段 "page" 序列化失败：坏值')
  })
})

describe('类型', () => {
  it('SearchOf 推导出结构化 search', () => {
    type Search = SearchOf<typeof listSchema>

    expectType<{
      page: number
      size: number
      keyword: string | undefined
      status: 'all' | 'enabled' | 'disabled'
      tags: readonly string[]
      active: boolean | undefined
    }>(listSchema.parse(params('')))

    const search: Search = {
      page: 1,
      size: 20,
      keyword: undefined,
      status: 'all',
      tags: [],
      active: undefined,
    }
    expect(search.page).toBe(1)
  })
})