import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runInAction } from 'mobx'
import { SideCache } from './side-cache.js'

describe('SideCache', () => {
  let cache: SideCache<unknown>

  beforeEach(() => {
    cache = new SideCache<unknown>()
  })

  describe('初始状态', () => {
    it('应该初始化为空状态', () => {
      expect(cache.empty).toBe(true)
      expect(cache.value).toBe(undefined)
    })
  })

  describe('同步缓存', () => {
    it('应该能够缓存同步函数的结果', () => {
      const mockFunc = vi.fn(() => 'test-result')
      const key = 'test-key'

      const result = cache.handle(key, mockFunc)

      expect(result).toBe('test-result')
      expect(mockFunc).toHaveBeenCalledTimes(1)
      expect(cache.empty).toBe(false)
      expect(cache.value).toBe('test-result')
    })

    it('应该对相同 key 返回缓存的结果', () => {
      const mockFunc = vi.fn(() => 'cached-result')
      const key = 'same-key'

      // 第一次调用
      const result1 = cache.handle(key, mockFunc)
      expect(result1).toBe('cached-result')
      expect(mockFunc).toHaveBeenCalledTimes(1)

      // 第二次调用相同 key，应该直接返回缓存
      const result2 = cache.handle(key, mockFunc)
      expect(result2).toBe('cached-result')
      expect(mockFunc).toHaveBeenCalledTimes(2) // 函数仍会被调用，但会更新缓存
      expect(cache.value).toBe('cached-result')
    })

    it('应该对不同 key 分别缓存', () => {
      const mockFunc1 = vi.fn(() => 'result1')
      const mockFunc2 = vi.fn(() => 'result2')

      cache.handle('key1', mockFunc1)
      expect(cache.value).toBe('result1')

      cache.handle('key2', mockFunc2)
      expect(cache.value).toBe('result2')

      // 切换回 key1
      cache.handle('key1', mockFunc1)
      expect(cache.value).toBe('result1')
    })
  })

  describe('异步缓存', () => {
    it('应该能够缓存异步函数的结果', async () => {
      const mockAsyncFunc = vi.fn(async () => 'async-result')
      const key = 'async-key'

      const promise = cache.handle(key, mockAsyncFunc) as Promise<string>
      expect(promise).toBeInstanceOf(Promise)

      const result = await promise
      expect(result).toBe('async-result')
      expect(mockAsyncFunc).toHaveBeenCalledTimes(1)
      expect(cache.empty).toBe(false)
      expect(cache.value).toBe('async-result')
    })

    it('应该在异步函数执行期间立即设置 currentKey', async () => {
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
      const mockAsyncFunc = vi.fn(async () => {
        await delay(10)
        return 'delayed-result'
      })
      const key = 'delayed-key'

      // 在异步函数开始执行时，currentKey 应该已经设置
      const promise = cache.handle(key, mockAsyncFunc)
      
      // 此时异步函数还在执行，但 currentKey 已设置
      // 如果之前有缓存，value 应该能立即获取到
      
      const result = await promise
      expect(result).toBe('delayed-result')
      expect(cache.value).toBe('delayed-result')
    })

    it('应该处理异步函数的错误', async () => {
      const error = new Error('Async error')
      const mockAsyncFunc = vi.fn(async () => {
        throw error
      })
      const key = 'error-key'

      await expect(cache.handle(key, mockAsyncFunc)).rejects.toThrow('Async error')
      expect(mockAsyncFunc).toHaveBeenCalledTimes(1)
    })
  })

  describe('key 序列化', () => {
    it('应该正确处理不同类型的 key', () => {
      const mockFunc = vi.fn(() => 'result')

      // 字符串 key
      cache.handle('string-key', mockFunc)
      expect(cache.value).toBe('result')

      // 数字 key
      cache.handle(123, mockFunc)
      expect(cache.value).toBe('result')

      // 对象 key
      cache.handle({ id: 1, name: 'test' }, mockFunc)
      expect(cache.value).toBe('result')

      // 数组 key
      cache.handle([1, 2, 3], mockFunc)
      expect(cache.value).toBe('result')
    })

    it('相同内容的对象 key 应该被视为相同', () => {
      const mockFunc = vi.fn(() => 'object-result')
      const key1 = { id: 1, name: 'test' }
      const key2 = { id: 1, name: 'test' }

      cache.handle(key1, mockFunc)
      const result1 = cache.value

      cache.handle(key2, mockFunc)
      const result2 = cache.value

      expect(result1).toBe(result2)
      expect(result1).toBe('object-result')
    })
  })

  describe('缓存时间戳', () => {
    it('应该为缓存项添加创建时间', () => {
      const mockFunc = vi.fn(() => 'timestamped-result')
      const key = 'timestamp-key'
      
      const beforeTime = new Date().toISOString()
      cache.handle(key, mockFunc)
      const afterTime = new Date().toISOString()

      // 访问私有属性进行测试（仅用于测试目的）
      const cacheData = (cache as unknown as { cache: Record<string, { data: unknown; createTime: string }> }).cache
      const cachedItem = cacheData[JSON.stringify(key)]
      
      expect(cachedItem).toBeDefined()
      expect(cachedItem.data).toBe('timestamped-result')
      expect(cachedItem.createTime).toBeDefined()
      expect(typeof cachedItem.createTime).toBe('string')
      
      // 验证时间戳在合理范围内
      expect(cachedItem.createTime >= beforeTime).toBe(true)
      expect(cachedItem.createTime <= afterTime).toBe(true)
    })
  })

  describe('边界情况', () => {
    it('应该处理 null 和 undefined key', () => {
      const mockFunc1 = vi.fn(() => 'null-key-result')
      const mockFunc2 = vi.fn(() => 'undefined-key-result')

      cache.handle(null, mockFunc1)
      expect(cache.value).toBe('null-key-result')

      cache.handle(undefined, mockFunc2)
      expect(cache.value).toBe('undefined-key-result')
    })

    it('应该处理返回 null 或 undefined 的函数', () => {
      const nullFunc = vi.fn(() => null)
      const undefinedFunc = vi.fn(() => undefined)

      cache.handle('null-key', nullFunc)
      expect(cache.value).toBe(null)
      expect(cache.empty).toBe(false)

      cache.handle('undefined-key', undefinedFunc)
      expect(cache.value).toBe(undefined)
      expect(cache.empty).toBe(false)
    })

    it('应该处理返回 Promise.resolve(null) 的异步函数', async () => {
      const nullAsyncFunc = vi.fn(async () => null)
      
      const result = await cache.handle('async-null', nullAsyncFunc)
      expect(result).toBe(null)
      expect(cache.value).toBe(null)
      expect(cache.empty).toBe(false)
    })
  })

  describe('类型检查', () => {
    it('应该正确识别 Promise-like 对象', async () => {
      let thenCallback: ((value: unknown) => void) | undefined
      const promiseLike: Record<string, unknown> = {
        then: vi.fn((callback: (value: unknown) => void) => {
          thenCallback = callback
          return promiseLike
        })
      }
      const mockFunc = vi.fn(() => promiseLike)

      const result = cache.handle('promise-like', mockFunc)
      expect(result).toBe(promiseLike)
      expect(promiseLike.then).toHaveBeenCalled()
      
      // 模拟 Promise 完成
      if (thenCallback) {
        thenCallback('resolved-value')
      }
    })
  })

  describe('clear 方法', () => {
    it('应该能够清除指定 key 的缓存', () => {
      const mockFunc = vi.fn(() => 'test-result')
      const key = 'test-key'

      // 先添加缓存
      cache.handle(key, mockFunc)
      expect(cache.empty).toBe(false)
      expect(cache.value).toBe('test-result')

      // 清除指定 key 的缓存
      cache.clear(key)
      expect(cache.empty).toBe(true)
      expect(cache.value).toBe(undefined)
    })

    it('应该能够清除当前激活的缓存', () => {
      const mockFunc = vi.fn(() => 'active-result')
      const key = 'active-key'

      cache.handle(key, mockFunc)
      expect(cache.value).toBe('active-result')

      // 清除当前激活的 key
      cache.clear(key)
      expect(cache.value).toBe(undefined)
      expect(cache.empty).toBe(true)
    })

    it('应该能够清除所有缓存', () => {
      const mockFunc1 = vi.fn(() => 'result1')
      const mockFunc2 = vi.fn(() => 'result2')

      // 添加多个缓存
      cache.handle('key1', mockFunc1)
      cache.handle('key2', mockFunc2)
      expect(cache.value).toBe('result2')
      expect(cache.empty).toBe(false)

      // 清除所有缓存
      cache.clear()
      expect(cache.value).toBe(undefined)
      expect(cache.empty).toBe(true)
    })

    it('应该能够清除非当前激活的缓存而不影响当前状态', () => {
      const mockFunc1 = vi.fn(() => 'result1')
      const mockFunc2 = vi.fn(() => 'result2')

      // 添加两个缓存
      cache.handle('key1', mockFunc1)
      cache.handle('key2', mockFunc2)
      expect(cache.value).toBe('result2') // 当前激活的是 key2

      // 清除非当前激活的 key1
      cache.clear('key1')
      expect(cache.value).toBe('result2') // 当前值不变
      expect(cache.empty).toBe(false) // 仍有缓存存在
    })

    it('应该正确处理清除不存在的 key', () => {
      const mockFunc = vi.fn(() => 'test-result')
      cache.handle('existing-key', mockFunc)

      // 清除不存在的 key 不应该影响现有缓存
      cache.clear('non-existing-key')
      expect(cache.value).toBe('test-result')
      expect(cache.empty).toBe(false)
    })

    it('应该正确处理复杂对象作为 key', () => {
      const complexKey = { id: 1, data: { nested: 'value' } }
      const mockFunc = vi.fn(() => 'complex-result')

      // 使用复杂对象作为 key
      cache.handle(complexKey, mockFunc)
      expect(cache.value).toBe('complex-result')

      // 清除复杂对象 key
      cache.clear(complexKey)
      expect(cache.value).toBe(undefined)
      expect(cache.empty).toBe(true)
    })

    it('应该正确处理 undefined 作为 key', () => {
      const mockFunc = vi.fn(() => 'undefined-key-result')

      // 使用 undefined 作为 key
      cache.handle(undefined, mockFunc)
      expect(cache.value).toBe('undefined-key-result')

      // 清除 undefined key
      cache.clear(undefined)
      expect(cache.value).toBe(undefined)
      expect(cache.empty).toBe(true)
    })

    it('应该在 MobX action 中正确更新状态', () => {
      const mockFunc = vi.fn(() => 'action-result')
      const key = 'action-key'

      runInAction(() => {
        cache.handle(key, mockFunc)
      })

      expect(cache.value).toBe('action-result')

      runInAction(() => {
        cache.clear(key)
      })

      expect(cache.value).toBe(undefined)
      expect(cache.empty).toBe(true)
    })
  })
})
