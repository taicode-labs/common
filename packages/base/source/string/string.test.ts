import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createRandomString } from './string.js'

describe('createRandomString 函数', () => {
  beforeEach(() => {
    // 重置随机数生成器的模拟
    vi.clearAllMocks()
  })

  it('应该生成指定长度的字符串', () => {
    const result = createRandomString(10)
    expect(result).toHaveLength(10)
  })

  it('应该为零长度生成空字符串', () => {
    const result = createRandomString(0)
    expect(result).toBe('')
  })

  it('应该在未指定时使用默认字符集', () => {
    const result = createRandomString(100)
    const defaultCharset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    
    // 检查结果只包含默认字符集中的字符
    for (const char of result) {
      expect(defaultCharset).toContain(char)
    }
  })

  it('应该在提供时使用自定义字符集', () => {
    const customCharset = '123'
    const result = createRandomString(10, customCharset)
    
    // 检查结果只包含自定义字符集中的字符
    for (const char of result) {
      expect(customCharset).toContain(char)
    }
  })

  it('应该在多次调用时生成不同的字符串', () => {
    const result1 = createRandomString(20)
    const result2 = createRandomString(20)
    
    // 虽然理论上可能相同，但实际上几乎不可能
    expect(result1).not.toBe(result2)
  })

  it('应该对单字符字符集正常工作', () => {
    const result = createRandomString(5, 'A')
    expect(result).toBe('AAAAA')
  })

  it('应该对字符集中的特殊字符正常工作', () => {
    const specialCharset = '!@#$%^&*()'
    const result = createRandomString(10, specialCharset)
    
    expect(result).toHaveLength(10)
    
    // 检查结果只包含特殊字符集中的字符
    for (const char of result) {
      expect(specialCharset).toContain(char)
    }
  })

  it('应该对字符集中的Unicode字符正常工作', () => {
    const unicodeCharset = '你好世界🎉'
    const result = createRandomString(5, unicodeCharset)
    
    expect(result).toHaveLength(5)
    
    // 检查结果只包含Unicode字符集中的字符
    for (const char of result) {
      expect(unicodeCharset).toContain(char)
    }
  })

  it('应该处理大长度值', () => {
    const result = createRandomString(1000)
    expect(result).toHaveLength(1000)
  })

  it('应该对固定的Math.random具有确定性', () => {
    // 模拟Math.random返回固定值
    const mockRandom = vi.spyOn(Math, 'random')
    mockRandom.mockReturnValueOnce(0) // 第一个字符
    mockRandom.mockReturnValueOnce(0.5) // 第二个字符
    
    const charset = 'ABC'
    const result = createRandomString(2, charset)
    
    // 基于模拟的随机值，应该返回特定的字符
    // Math.floor(0 * 3) = 0 -> 'A'
    // Math.floor(0.5 * 3) = 1 -> 'B'
    expect(result).toBe('AB')
    
    mockRandom.mockRestore()
  })
})
