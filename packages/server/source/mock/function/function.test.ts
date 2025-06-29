import { describe, it, expect } from 'vitest'
import { mockFunction } from './function'

describe('mockFunction', () => {
  it('应能记录调用参数和返回值', () => {
    const fn = mockFunction((a: number, b: number) => a + b)
    expect(fn(1, 2)).toBe(3)
    expect(fn(2, 3)).toBe(5)
    expect(fn.mockCalls).toEqual([[1, 2], [2, 3]])
    expect(fn.mockResults[0]).toEqual({ type: 'return', value: 3 })
    expect(fn.mockResults[1]).toEqual({ type: 'return', value: 5 })
  })

  it('应能记录抛出的异常', () => {
    const error = new Error('fail')
    const fn = mockFunction(() => { throw error })
    expect(() => fn(1)).toThrow(error)
    expect(fn.mockResults[0]).toEqual({ type: 'throw', value: error })
  })

  it('mockImplementation 可动态替换实现', () => {
    const fn = mockFunction((x: number) => x + 1)
    expect(fn(1)).toBe(2)
    fn.mockImplementation((x: number) => x * 2)
    expect(fn(2)).toBe(4)
  })

  it('mockReturnValue 可设置固定返回值', () => {
    const fn = mockFunction().mockReturnValue(42)
    expect(fn()).toBe(42)
    expect(fn(1, 2)).toBe(42)
  })

  it('mockResolvedValue 应返回 Promise.resolve', async () => {
    const fn = mockFunction().mockResolvedValue('ok')
    await expect(fn()).resolves.toBe('ok')
  })

  it('mockRejectedValue 应返回 Promise.reject', async () => {
    const fn = mockFunction().mockRejectedValue('fail')
    await expect(fn()).rejects.toBe('fail')
  })

  it('mockClear 应清空调用记录', () => {
    const fn = mockFunction((x: number) => x)
    fn(1)
    fn(2)
    fn.mockClear()
    expect(fn.mockCalls.length).toBe(0)
    expect(fn.mockResults.length).toBe(0)
  })

  it('mockReset 应重置实现和调用记录', () => {
    const fn = mockFunction((x: number) => x + 1)
    fn(1)
    fn.mockImplementation((x: number) => x + 10)
    fn(2)
    fn.mockReset()
    expect(fn.mockCalls.length).toBe(0)
    expect(fn.mockResults.length).toBe(0)
    expect(fn(3)).toBe(4) // 恢复为初始实现
  })
})
