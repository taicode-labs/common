import { describe, expect, it } from 'vitest'

import {
  decodeCursor,
  decodeCursorId,
  decodeCursorPayload,
  encodeCursor,
  InvalidCursorError,
  queryCursorPage,
  toCursorPage,
} from './cursor.js'

describe('cursor codec', () => {
  it('编码后可原样解码，且不暴露明文', () => {
    const cursor = encodeCursor({ id: 'sms-1' })

    expect(cursor).not.toContain('sms-1')
    expect(decodeCursor(cursor)).toEqual({ id: 'sms-1' })
  })

  it('空串与非法内容都抛 InvalidCursorError', () => {
    expect(() => decodeCursor('')).toThrow(InvalidCursorError)
    expect(() => decodeCursor('not-a-cursor')).toThrow(InvalidCursorError)
    expect(() => decodeCursor(Buffer.from('{"id":[1]}').toString('base64url'))).toThrow(InvalidCursorError)
    expect(() => decodeCursor(Buffer.from('"plain"').toString('base64url'))).toThrow(InvalidCursorError)
  })
})

describe('toCursorPage', () => {
  const rows = (ids: string[]) => ids.map(id => ({ id }))

  it('没有多余记录时返回整批且 next 为 null', () => {
    const result = toCursorPage(rows(['a', 'b']), 2)

    expect(result.list.map(row => row.id)).toEqual(['a', 'b'])
    expect(result.next).toBeNull()
  })

  it('多取到一条时只返回 size 条，并把最后一条编码成游标', () => {
    const result = toCursorPage(rows(['a', 'b', 'c']), 2)

    expect(result.list.map(row => row.id)).toEqual(['a', 'b'])
    expect(decodeCursorId(result.next!)).toBe('b')
  })

  it('空集合不会产生游标', () => {
    expect(toCursorPage([], 20)).toEqual({ list: [], next: null })
  })

  it('支持携带排序键的键值游标', () => {
    const rows = [
      { id: 'a', createdTime: '2026-12-12T01:00:00.000Z' },
      { id: 'b', createdTime: '2026-12-12T02:00:00.000Z' },
      { id: 'c', createdTime: '2026-12-12T03:00:00.000Z' },
    ]

    const result = toCursorPage(rows, 2, row => ({ id: row.id, createdTime: row.createdTime }))

    expect(result.next).not.toBeNull()
    expect(decodeCursorPayload(result.next!)).toEqual({
      id: 'b',
      createdTime: '2026-12-12T02:00:00.000Z',
    })
  })
})

describe('queryCursorPage', () => {
  it('由分页器负责多取一条，业务函数只按 take 查', async () => {
    const takeSpy: number[] = []
    const result = await queryCursorPage(async (take) => {
      takeSpy.push(take)
      return [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    }, 2)

    expect(takeSpy).toEqual([3])
    expect(result.list.map(row => row.id)).toEqual(['a', 'b'])
    expect(decodeCursorId(result.next!)).toBe('b')
  })
})

describe('decodeCursorId', () => {
  it('非法游标返回 null 交给调用方转 400', () => {
    expect(decodeCursorId('not-a-cursor')).toBeNull()
    expect(decodeCursorId('')).toBeNull()
  })
})

describe('decodeCursorPayload', () => {
  it('保留完整载荷，非法游标返回 null', () => {
    expect(decodeCursorPayload(encodeCursor({ id: 'a', createdTime: 1 }))).toEqual({ id: 'a', createdTime: 1 })
    expect(decodeCursorPayload('not-a-cursor')).toBeNull()
  })
})
