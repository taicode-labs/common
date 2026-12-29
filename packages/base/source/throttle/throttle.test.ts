import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { throttle, throttleMethod } from './throttle.js'

describe('throttle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('throttle', () => {
    it('应该立即执行第一次调用', () => {
      const mockFn = vi.fn().mockReturnValue('result')
      const throttledFn = throttle(mockFn, 100)

      const result = throttledFn('arg1', 'arg2')
      
      expect(mockFn).toHaveBeenCalledOnce()
      expect(mockFn).toHaveBeenCalledWith('arg1', 'arg2')
      expect(result).toBe('result')
    })

    it('应该在间隔时间内忽略后续调用', () => {
      const mockFn = vi.fn().mockReturnValue('result')
      const throttledFn = throttle(mockFn, 100)

      // 第一次调用应该立即执行
      throttledFn('first')
      expect(mockFn).toHaveBeenCalledOnce()

      // 在间隔时间内的调用应该被忽略
      throttledFn('second')
      throttledFn('third')
      expect(mockFn).toHaveBeenCalledOnce()
    })

    it('应该在间隔时间结束后允许新的调用', () => {
      const mockFn = vi.fn().mockReturnValue('result')
      const throttledFn = throttle(mockFn, 100)

      // 第一次调用
      throttledFn('first')
      expect(mockFn).toHaveBeenCalledOnce()

      // 推进时间超过间隔
      vi.advanceTimersByTime(150)

      // 现在应该允许新的调用
      throttledFn('second')
      expect(mockFn).toHaveBeenCalledTimes(2)
      expect(mockFn).toHaveBeenLastCalledWith('second')
    })

    it('应该支持 leading: false 选项', () => {
      const mockFn = vi.fn().mockReturnValue('result')
      const throttledFn = throttle(mockFn, 100, { leading: false })

      // 第一次调用不应该立即执行
      throttledFn('first')
      expect(mockFn).not.toHaveBeenCalled()
    })

    it('应该支持 trailing: true 选项', () => {
      const mockFn = vi.fn().mockReturnValue('result')
      const throttledFn = throttle(mockFn, 100, { trailing: true })

      // 第一次调用
      throttledFn('first')
      expect(mockFn).toHaveBeenCalledOnce()

      // 在间隔时间内的调用
      throttledFn('second')
      throttledFn('third')

      // 推进时间，应该执行 trailing 调用
      vi.advanceTimersByTime(100)
      expect(mockFn).toHaveBeenCalledTimes(2)
      expect(mockFn).toHaveBeenLastCalledWith('third')
    })

    it('应该支持 trailing: false 选项', () => {
      const mockFn = vi.fn().mockReturnValue('result')
      const throttledFn = throttle(mockFn, 100, { trailing: false })

      // 第一次调用
      throttledFn('first')
      expect(mockFn).toHaveBeenCalledOnce()

      // 在间隔时间内的调用
      throttledFn('second')
      throttledFn('third')

      // 推进时间，不应该执行 trailing 调用
      vi.advanceTimersByTime(100)
      expect(mockFn).toHaveBeenCalledOnce()
    })

    it('应该保持 this 上下文', () => {
      class TestClass {
        value = 'test-value'
        
        getValue() {
          return this.value
        }
      }

      const instance = new TestClass()
      const throttledMethod = throttle(instance.getValue, 100)
      
      const result = throttledMethod.call(instance)
      expect(result).toBe('test-value')
    })

    it('应该返回最后一次执行的结果', () => {
      const mockFn = vi.fn()
        .mockReturnValueOnce('first')
        .mockReturnValueOnce('second')
      
      const throttledFn = throttle(mockFn, 100)

      const result1 = throttledFn()
      expect(result1).toBe('first')

      // 在间隔时间内，应该返回缓存的结果
      const result2 = throttledFn()
      expect(result2).toBe('first')

      // 推进时间后的新调用
      vi.advanceTimersByTime(150)
      const result3 = throttledFn()
      expect(result3).toBe('second')
    })
  })

  describe('throttle decorator', () => {
    it('应该装饰类方法', () => {
      class TestClass {
        callCount = 0
        
        @throttleMethod(100)
        increment() {
          this.callCount++
          return this.callCount
        }
      }

      const instance = new TestClass()
      
      // 第一次调用应该立即执行
      const result1 = instance.increment()
      expect(result1).toBe(1)
      expect(instance.callCount).toBe(1)

      // 快速连续调用应该被节流
      instance.increment()
      instance.increment()
      expect(instance.callCount).toBe(1)
    })

    it('应该为每个实例独立工作', () => {
      class TestClass {
        callCount = 0
        
        @throttleMethod(100)
        increment() {
          this.callCount++
          return this.callCount
        }
      }

      const instance1 = new TestClass()
      const instance2 = new TestClass()
      
      instance1.increment()
      instance2.increment()
      
      expect(instance1.callCount).toBe(1)
      expect(instance2.callCount).toBe(1)
    })

    it('应该支持带选项的装饰器', () => {
      class TestClass {
        callCount = 0
        
        @throttleMethod(100, { trailing: true })
        increment() {
          this.callCount++
          return this.callCount
        }
      }

      const instance = new TestClass()
      
      // 第一次调用立即执行，后续调用延迟到窗口结束
      instance.increment()
      expect(instance.callCount).toBe(1)

      instance.increment()
      vi.advanceTimersByTime(100)
      expect(instance.callCount).toBe(2)
    })

    it('装饰器应接受 leading: false', () => {
      class TestClass {
        callCount = 0

        @throttleMethod(100, { leading: false, trailing: true })
        increment() {
          this.callCount++
          return this.callCount
        }
      }

      const instance = new TestClass()

      instance.increment()
      expect(instance.callCount).toBe(0)

      vi.advanceTimersByTime(100)
      expect(instance.callCount).toBe(1)
    })

    it('应该处理带参数的方法', () => {
      class TestClass {
        lastArgs: unknown[] = []
        
        @throttleMethod(100)
        saveArgs(...args: unknown[]) {
          this.lastArgs = args
          return args.length
        }
      }

      const instance = new TestClass()
      
      const result = instance.saveArgs(1, 2, 3)
      expect(result).toBe(3)
      expect(instance.lastArgs).toEqual([1, 2, 3])

      // 在间隔时间内的调用应该被忽略
      instance.saveArgs(4, 5, 6, 7)
      expect(instance.lastArgs).toEqual([1, 2, 3]) // 应该保持原值
    })
  })
})
