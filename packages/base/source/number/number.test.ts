import { describe, it, expect } from 'vitest'
import { bigintToNumber } from './number.js'

describe('bigintToNumber 函数', () => {
  it('应该将小的 bigint 转换为 number', () => {
    const result = bigintToNumber(123n)
    expect(result).toBe(123)
  })

  it('应该将负数 bigint 转换为 number', () => {
    const result = bigintToNumber(-456n)
    expect(result).toBe(-456)
  })

  it('应该将零 bigint 转换为 number', () => {
    const result = bigintToNumber(0n)
    expect(result).toBe(0)
  })

  it('应该为 null 输入返回 0', () => {
    const result = bigintToNumber(null)
    expect(result).toBe(0)
  })

  it('应该处理 MAX_SAFE_INTEGER 的 bigint', () => {
    const maxSafe = BigInt(Number.MAX_SAFE_INTEGER)
    const result = bigintToNumber(maxSafe)
    expect(result).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('应该处理 MIN_SAFE_INTEGER 的 bigint', () => {
    const minSafe = BigInt(Number.MIN_SAFE_INTEGER)
    const result = bigintToNumber(minSafe)
    expect(result).toBe(Number.MIN_SAFE_INTEGER)
  })

  it('应该为 bigint 溢出（正数）返回 MAX_SAFE_INTEGER', () => {
    const tooBig = BigInt(Number.MAX_SAFE_INTEGER) + 1n
    const result = bigintToNumber(tooBig)
    expect(result).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('应该为 bigint 溢出（负数）返回 MAX_SAFE_INTEGER', () => {
    const tooSmall = BigInt(Number.MIN_SAFE_INTEGER) - 1n
    const result = bigintToNumber(tooSmall)
    expect(result).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('应该处理非常大的 bigint', () => {
    const veryLarge = 999999999999999999999n
    const result = bigintToNumber(veryLarge)
    expect(result).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('应该处理从 number 创建的 bigint', () => {
    const bigintFromNumber = BigInt(42)
    const result = bigintToNumber(bigintFromNumber)
    expect(result).toBe(42)
  })
})
