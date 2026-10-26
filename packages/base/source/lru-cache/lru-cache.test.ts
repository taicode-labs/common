import { describe, it, expect } from 'vitest'
import { LruCache } from './lru-cache.js'

describe('LruCache', () => {
  describe('构造函数', () => {
    it('应该创建默认容量为100的缓存', () => {
      const cache = new LruCache<string>()
      expect(cache.capacity).toBe(100)
      expect(cache.size).toBe(0)
    })

    it('应该创建指定容量的缓存', () => {
      const cache = new LruCache<string>(50)
      expect(cache.capacity).toBe(50)
      expect(cache.size).toBe(0)
    })

    it('应该在容量小于等于0时抛出错误', () => {
      expect(() => new LruCache<string>(0)).toThrow('maxSize must be greater than 0')
      expect(() => new LruCache<string>(-1)).toThrow('maxSize must be greater than 0')
    })
  })

  describe('基本操作', () => {
    it('应该能设置和获取值', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      expect(cache.get('key1')).toBe('value1')
      expect(cache.size).toBe(1)
    })

    it('应该在键不存在时返回undefined', () => {
      const cache = new LruCache<string>(3)
      expect(cache.get('nonexistent')).toBeUndefined()
    })

    it('应该正确检查键是否存在', () => {
      const cache = new LruCache<string>(3)
      
      expect(cache.has('key1')).toBe(false)
      cache.set('key1', 'value1')
      expect(cache.has('key1')).toBe(true)
    })

    it('应该能更新现有键的值', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      cache.set('key1', 'updated_value1')
      
      expect(cache.get('key1')).toBe('updated_value1')
      expect(cache.size).toBe(1)
    })

    it('应该能删除键', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      expect(cache.delete('key1')).toBe(true)
      expect(cache.has('key1')).toBe(false)
      expect(cache.size).toBe(0)
    })

    it('应该在删除不存在的键时返回false', () => {
      const cache = new LruCache<string>(3)
      expect(cache.delete('nonexistent')).toBe(false)
    })

    it('应该能清空缓存', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      
      cache.clear()
      expect(cache.size).toBe(0)
      expect(cache.has('key1')).toBe(false)
      expect(cache.has('key2')).toBe(false)
    })
  })

  describe('LRU 行为', () => {
    it('应该在达到容量限制时移除最久未使用的项', () => {
      const cache = new LruCache<string>(2)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.set('key3', 'value3') // 这应该移除 key1
      
      expect(cache.has('key1')).toBe(false)
      expect(cache.has('key2')).toBe(true)
      expect(cache.has('key3')).toBe(true)
      expect(cache.size).toBe(2)
    })

    it('应该在访问时更新使用顺序', () => {
      const cache = new LruCache<string>(2)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.get('key1') // 使 key1 成为最近使用的
      cache.set('key3', 'value3') // 这应该移除 key2，而不是 key1
      
      expect(cache.has('key1')).toBe(true)
      expect(cache.has('key2')).toBe(false)
      expect(cache.has('key3')).toBe(true)
    })

    it('应该在更新现有键时保持其为最近使用', () => {
      const cache = new LruCache<string>(2)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.set('key1', 'updated_value1') // 更新 key1
      cache.set('key3', 'value3') // 这应该移除 key2
      
      expect(cache.has('key1')).toBe(true)
      expect(cache.get('key1')).toBe('updated_value1')
      expect(cache.has('key2')).toBe(false)
      expect(cache.has('key3')).toBe(true)
    })
  })

  describe('遍历方法', () => {
    it('应该返回正确的键列表（按使用顺序）', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.set('key3', 'value3')
      cache.get('key1') // 使 key1 成为最近使用的
      
      const keys = cache.keys()
      expect(keys).toEqual(['key1', 'key3', 'key2'])
    })

    it('应该返回正确的值列表（按使用顺序）', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.set('key3', 'value3')
      cache.get('key1') // 使 key1 成为最近使用的
      
      const values = cache.values()
      expect(values).toEqual(['value1', 'value3', 'value2'])
    })

    it('应该返回正确的键值对列表（按使用顺序）', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.set('key3', 'value3')
      cache.get('key1') // 使 key1 成为最近使用的
      
      const entries = cache.entries()
      expect(entries).toEqual([
        ['key1', 'value1'],
        ['key3', 'value3'],
        ['key2', 'value2']
      ])
    })

    it('应该在空缓存时返回空数组', () => {
      const cache = new LruCache<string>(3)
      
      expect(cache.keys()).toEqual([])
      expect(cache.values()).toEqual([])
      expect(cache.entries()).toEqual([])
    })
  })

  describe('边界情况', () => {
    it('应该处理容量为1的缓存', () => {
      const cache = new LruCache<string>(1)
      
      cache.set('key1', 'value1')
      expect(cache.get('key1')).toBe('value1')
      
      cache.set('key2', 'value2')
      expect(cache.has('key1')).toBe(false)
      expect(cache.get('key2')).toBe('value2')
      expect(cache.size).toBe(1)
    })

    it('应该处理大量的操作', () => {
      const cache = new LruCache<number>(100)
      
      // 添加200个项目
      for (let i = 0; i < 200; i++) {
        cache.set(`key${i}`, i)
      }
      
      expect(cache.size).toBe(100)
      
      // 前100个应该被移除
      for (let i = 0; i < 100; i++) {
        expect(cache.has(`key${i}`)).toBe(false)
      }
      
      // 后100个应该存在
      for (let i = 100; i < 200; i++) {
        expect(cache.has(`key${i}`)).toBe(true)
        expect(cache.get(`key${i}`)).toBe(i)
      }
    })

    it('应该处理复杂的对象类型', () => {
      interface TestObject {
        id: number
        name: string
        data: { count: number }
      }

      const cache = new LruCache<TestObject>(3)
      
      const obj1: TestObject = { id: 1, name: 'test1', data: { count: 10 } }
      const obj2: TestObject = { id: 2, name: 'test2', data: { count: 20 } }
      
      cache.set('obj1', obj1)
      cache.set('obj2', obj2)
      
      expect(cache.get('obj1')).toEqual(obj1)
      expect(cache.get('obj2')).toEqual(obj2)
    })

    it('应该处理null和undefined值', () => {
      const cache = new LruCache<string | null | undefined>(3)
      
      cache.set('null', null)
      cache.set('undefined', undefined)
      
      expect(cache.get('null')).toBeNull()
      expect(cache.get('undefined')).toBeUndefined()
      expect(cache.has('null')).toBe(true)
      expect(cache.has('undefined')).toBe(true)
    })
  })

  describe('性能和内存', () => {
    it('应该在删除后正确管理内存', () => {
      const cache = new LruCache<string>(3)
      
      cache.set('key1', 'value1')
      cache.set('key2', 'value2')
      cache.set('key3', 'value3')
      
      expect(cache.size).toBe(3)
      
      cache.delete('key2')
      expect(cache.size).toBe(2)
      expect(cache.keys()).toEqual(['key3', 'key1'])
    })

    it('应该正确处理连续的相同键设置', () => {
      const cache = new LruCache<string>(2)
      
      cache.set('key1', 'value1')
      cache.set('key1', 'value1_updated')
      cache.set('key1', 'value1_final')
      
      expect(cache.size).toBe(1)
      expect(cache.get('key1')).toBe('value1_final')
    })
  })

  describe('实际使用场景', () => {
    it('应该能用作函数结果缓存', () => {
      const cache = new LruCache<number>(3)
      let computeCount = 0
      
      function expensiveCompute(n: number): number {
        const cacheKey = `compute_${n}`
        
        if (cache.has(cacheKey)) {
          return cache.get(cacheKey)!
        }
        
        computeCount++
        const result = n * n // 模拟昂贵的计算
        cache.set(cacheKey, result)
        return result
      }
      
      // 第一次计算
      expect(expensiveCompute(5)).toBe(25)
      expect(computeCount).toBe(1)
      
      // 缓存命中
      expect(expensiveCompute(5)).toBe(25)
      expect(computeCount).toBe(1)
      
      // 新的计算
      expect(expensiveCompute(6)).toBe(36)
      expect(computeCount).toBe(2)
    })

    it('应该能用作API响应缓存', () => {
      interface ApiResponse {
        data: unknown[]
        timestamp: number
      }

      const cache = new LruCache<ApiResponse>(10)
      
      const mockApiResponse: ApiResponse = {
        data: [{ id: 1, name: 'test' }],
        timestamp: Date.now()
      }
      
      cache.set('/api/users', mockApiResponse)
      
      const cachedResponse = cache.get('/api/users')
      expect(cachedResponse).toEqual(mockApiResponse)
      expect(cachedResponse?.data).toHaveLength(1)
    })
  })
})
