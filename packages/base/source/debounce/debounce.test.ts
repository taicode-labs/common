import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { debounce, debounceMethod } from './debounce.js'

describe('debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('debounce', () => {
    it('应该延迟函数执行', async () => {
      const mockFn = vi.fn().mockResolvedValue('result')
      const debouncedFn = debounce(mockFn, 100)

      const promise = debouncedFn('arg1', 'arg2')
      
      // 函数不应该立即执行
      expect(mockFn).not.toHaveBeenCalled()
      
      // 推进时间
      vi.advanceTimersByTime(100)
      await promise
      
      expect(mockFn).toHaveBeenCalledOnce()
      expect(mockFn).toHaveBeenCalledWith('arg1', 'arg2')
    })

    it('应该取消之前的调用', async () => {
      const mockFn = vi.fn().mockResolvedValue('result')
      const debouncedFn = debounce(mockFn, 100)

      // 快速连续调用
      const firstPromise = debouncedFn('first')
      const secondPromise = debouncedFn('second')
      const finalPromise = debouncedFn('third')

      // 推进时间
      vi.advanceTimersByTime(100)
      await expect(Promise.all([firstPromise, secondPromise, finalPromise]))
        .resolves.toEqual(['result', 'result', 'result'])

      // 只应该执行最后一次调用
      expect(mockFn).toHaveBeenCalledOnce()
      expect(mockFn).toHaveBeenCalledWith('third')
    })

    it('应该处理同步函数', async () => {
      const mockFn = vi.fn().mockReturnValue('sync-result')
      const debouncedFn = debounce(mockFn, 100)

      const promise = debouncedFn('arg')
      vi.advanceTimersByTime(100)
      
      const result = await promise
      expect(result).toBe('sync-result')
      expect(mockFn).toHaveBeenCalledWith('arg')
    })

    it('应该处理异步函数', async () => {
      const mockFn = vi.fn().mockResolvedValue('async-result')
      const debouncedFn = debounce(mockFn, 100)

      const promise = debouncedFn('arg')
      vi.advanceTimersByTime(100)
      
      const result = await promise
      expect(result).toBe('async-result')
    })

    it('应该处理函数执行错误', async () => {
      const error = new Error('Test error')
      const mockFn = vi.fn().mockRejectedValue(error)
      const debouncedFn = debounce(mockFn, 100)

      const promise = debouncedFn('arg')
      vi.advanceTimersByTime(100)
      
      await expect(promise).rejects.toThrow('Test error')
    })

    it('应该保持 this 上下文', async () => {
      class TestClass {
        value = 'test-value'
        
        getValue() {
          return this.value
        }
      }

      const instance = new TestClass()
      const debouncedMethod = debounce(instance.getValue, 100)
      
      const promise = debouncedMethod.call(instance)
      vi.advanceTimersByTime(100)
      
      const result = await promise
      expect(result).toBe('test-value')
    })
  })

  describe('debounce decorator', () => {
    it('应该装饰类方法', async () => {
      class TestClass {
        callCount = 0
        
        @debounceMethod(100)
        async increment() {
          this.callCount++
          return this.callCount
        }
      }

      const instance = new TestClass()
      
      // 快速连续调用
      instance.increment()
      instance.increment()
      instance.increment()

      // 推进时间
      vi.advanceTimersByTime(100)
      
      // 只应该执行一次
      expect(instance.callCount).toBe(1)
    })

    it('应该为每个实例独立工作', async () => {
      class TestClass {
        value = 0
        
        @debounceMethod(100)
        async setValue(newValue: number) {
          this.value = newValue
          return this.value
        }
      }

      const instance1 = new TestClass()
      const instance2 = new TestClass()
      
      const promise1 = instance1.setValue(10)
      const promise2 = instance2.setValue(20)

      vi.advanceTimersByTime(100)
      
      await Promise.all([promise1, promise2])
      
      expect(instance1.value).toBe(10)
      expect(instance2.value).toBe(20)
    })

    it('应该处理带参数的方法', async () => {
      class TestClass {
        lastArgs: unknown[] = []
        
        @debounceMethod(100)
        async saveArgs(...args: unknown[]) {
          this.lastArgs = args
          return args
        }
      }

      const instance = new TestClass()
      
      instance.saveArgs(1, 2, 3)
      instance.saveArgs(4, 5, 6)
      const promise = instance.saveArgs(7, 8, 9)

      vi.advanceTimersByTime(100)
      const result = await promise
      
      expect(result).toEqual([7, 8, 9])
      expect(instance.lastArgs).toEqual([7, 8, 9])
    })
  })
})
