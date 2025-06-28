import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SideCache } from './side-cache'

describe('SideCache', () => {
  let sideCache: SideCache<string>

  beforeEach(() => {
    sideCache = new SideCache<string>()
  })

  it('应该创建一个新的SideCache实例', () => {
    expect(sideCache).toBeInstanceOf(SideCache)
    expect(sideCache.value).toBeNull()
  })

  it('应该处理异步函数并缓存结果', async () => {
    const mockFunc = vi.fn().mockResolvedValue('测试数据')
    const key = { id: 1, name: '测试键' }
    
    const result = await sideCache.handle(key, mockFunc)
    
    expect(result).toBe('测试数据')
    expect(sideCache.value).toBe('测试数据')
    expect(mockFunc).toHaveBeenCalledTimes(1)
  })

  it('应该为不同的键缓存不同的值', async () => {
    const mockFunc1 = vi.fn().mockResolvedValue('数据1')
    const mockFunc2 = vi.fn().mockResolvedValue('数据2')
    const key1 = { id: 1 }
    const key2 = { id: 2 }
    
    await sideCache.handle(key1, mockFunc1)
    expect(sideCache.value).toBe('数据1')
    
    await sideCache.handle(key2, mockFunc2)
    expect(sideCache.value).toBe('数据2')
  })

  it('应该在函数返回null时不缓存结果', async () => {
    const mockFunc = vi.fn().mockResolvedValue(null)
    const key = { id: 1 }
    
    const result = await sideCache.handle(key, mockFunc)
    
    expect(result).toBeNull()
    expect(sideCache.value).toBeNull()
  })

  it('应该正确处理相同键的多次调用', async () => {
    const mockFunc = vi.fn().mockResolvedValue('缓存数据')
    const key = { id: 1, name: '相同键' }
    
    // 第一次调用
    await sideCache.handle(key, mockFunc)
    expect(sideCache.value).toBe('缓存数据')
    
    // 第二次调用相同键
    const mockFunc2 = vi.fn().mockResolvedValue('新数据')
    await sideCache.handle(key, mockFunc2)
    expect(sideCache.value).toBe('新数据')
    
    // 验证两个函数都被调用了
    expect(mockFunc).toHaveBeenCalledTimes(1)
    expect(mockFunc2).toHaveBeenCalledTimes(1)
  })

  it('应该正确序列化复杂的键对象', async () => {
    const mockFunc = vi.fn().mockResolvedValue('复杂键数据')
    const complexKey = {
      nested: {
        array: [1, 2, 3],
        string: '测试',
        boolean: true
      }
    }
    
    await sideCache.handle(complexKey, mockFunc)
    expect(sideCache.value).toBe('复杂键数据')
  })

  it('应该处理异步函数抛出的错误', async () => {
    const mockFunc = vi.fn().mockRejectedValue(new Error('测试错误'))
    const key = { id: 1 }
    
    await expect(() => sideCache.handle(key, mockFunc)).rejects.toThrow('测试错误')
    expect(sideCache.value).toBeNull()
  })

  it('应该在没有设置当前键时返回null', () => {
    expect(sideCache.value).toBeNull()
  })

  it('应该处理数字类型的缓存数据', async () => {
    const numberCache = new SideCache<number>()
    const mockFunc = vi.fn().mockResolvedValue(42)
    const key = 'number-key'
    
    const result = await numberCache.handle(key, mockFunc)
    
    expect(result).toBe(42)
    expect(numberCache.value).toBe(42)
  })

  it('应该处理对象类型的缓存数据', async () => {
    interface TestData {
      id: number
      name: string
    }
    
    const objectCache = new SideCache<TestData>()
    const testData: TestData = { id: 1, name: '测试对象' }
    const mockFunc = vi.fn().mockResolvedValue(testData)
    const key = 'object-key'
    
    const result = await objectCache.handle(key, mockFunc)
    
    expect(result).toEqual(testData)
    expect(objectCache.value).toEqual(testData)
  })
})
