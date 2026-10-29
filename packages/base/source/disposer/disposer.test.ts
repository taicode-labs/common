import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Disposer } from './disposer.js'
import { logger } from '../logger/index.js'

describe('Disposer', () => {
  let disposer: Disposer

  beforeEach(() => {
    disposer = new Disposer()
  })

  describe('add', () => {
    it('应该能够添加清理函数', () => {
      const cleanupFn = vi.fn()
      
      expect(() => {
        disposer.add(cleanupFn)
      }).not.toThrow()
    })

    it('应该能够添加多个清理函数', async () => {
      const cleanupFn1 = vi.fn()
      const cleanupFn2 = vi.fn()
      const cleanupFn3 = vi.fn()
      
      disposer.add(cleanupFn1)
      disposer.add(cleanupFn2)
      disposer.add(cleanupFn3)

      await disposer.dispose()

      expect(cleanupFn1).toHaveBeenCalledOnce()
      expect(cleanupFn2).toHaveBeenCalledOnce()
      expect(cleanupFn3).toHaveBeenCalledOnce()
    })

    it('应该能够添加返回不同类型的清理函数', async () => {
      const voidFn = vi.fn(() => {})
      const stringFn = vi.fn(() => 'cleanup result')
      const numberFn = vi.fn(() => 42)
      const promiseFn = vi.fn(() => Promise.resolve('async cleanup'))
      
      disposer.add(voidFn)
      disposer.add(stringFn)
      disposer.add(numberFn)
      disposer.add(promiseFn)

      await disposer.dispose()

      expect(voidFn).toHaveBeenCalled()
      expect(stringFn).toHaveBeenCalled()
      expect(numberFn).toHaveBeenCalled()
      expect(promiseFn).toHaveBeenCalled()
    })
  })

  describe('dispose', () => {
    it('应该执行所有清理函数', async () => {
      const cleanupFn1 = vi.fn()
      const cleanupFn2 = vi.fn()
      const cleanupFn3 = vi.fn()
      
      disposer.add(cleanupFn1)
      disposer.add(cleanupFn2)
      disposer.add(cleanupFn3)

      await disposer.dispose()

      expect(cleanupFn1).toHaveBeenCalledOnce()
      expect(cleanupFn2).toHaveBeenCalledOnce()
      expect(cleanupFn3).toHaveBeenCalledOnce()
    })

    it('应该按添加顺序的**逆序**（LIFO）执行清理函数', async () => {
      const executionOrder: number[] = []
      
      disposer.add(() => executionOrder.push(1))
      disposer.add(() => executionOrder.push(2))
      disposer.add(() => executionOrder.push(3))

      await disposer.dispose()

      // 后创建的东西依赖先创建的，必须后销毁
      expect(executionOrder).toEqual([3, 2, 1])
    })

    it('应该按添加顺序的**逆序**（LIFO）执行异步清理函数', async () => {
      const executionOrder: number[] = []

      disposer.add(async () => {
        await Promise.resolve()
        executionOrder.push(1)
      })
      disposer.add(async () => {
        await Promise.resolve()
        executionOrder.push(2)
      })
      disposer.add(async () => {
        await Promise.resolve()
        executionOrder.push(3)
      })

      await disposer.dispose()

      expect(executionOrder).toEqual([3, 2, 1])
    })

    it('应该处理清理函数中的错误', async () => {
      const workingFn1 = vi.fn()
      const errorFn = vi.fn(() => {
        throw new Error('Cleanup error')
      })
      const workingFn2 = vi.fn()
      
      // 模拟 logger.error
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
      
      disposer.add(workingFn1)
      disposer.add(errorFn)
      disposer.add(workingFn2)

      // dispose 不应该抛出错误
      await expect(disposer.dispose()).resolves.toBeUndefined()

      // 所有函数都应该被调用
      expect(workingFn1).toHaveBeenCalled()
      expect(errorFn).toHaveBeenCalled()
      expect(workingFn2).toHaveBeenCalled()

      // 错误应该被记录
      expect(loggerErrorSpy).toHaveBeenCalledWith({ error: expect.any(Error) }, '[disposer] cleanup failed')
      
      loggerErrorSpy.mockRestore()
    })

    it('应该在执行后清空清理函数列表', async () => {
      const cleanupFn = vi.fn()
      
      disposer.add(cleanupFn)
      await disposer.dispose()

      expect(cleanupFn).toHaveBeenCalledOnce()

      // 再次调用 dispose 不应该执行任何函数
      await disposer.dispose()
      expect(cleanupFn).toHaveBeenCalledOnce()
    })

    it('应该能够在清空后重新添加清理函数', async () => {
      const firstCleanup = vi.fn()
      const secondCleanup = vi.fn()
      
      disposer.add(firstCleanup)
      await disposer.dispose()

      disposer.add(secondCleanup)
      await disposer.dispose()

      expect(firstCleanup).toHaveBeenCalledOnce()
      expect(secondCleanup).toHaveBeenCalledOnce()
    })

    it('应该在没有清理函数时安全执行', async () => {
      await expect(disposer.dispose()).resolves.toBeUndefined()
    })

    it('应该能够多次调用 dispose', async () => {
      const cleanupFn = vi.fn()
      
      disposer.add(cleanupFn)
      
      await disposer.dispose()
      await disposer.dispose()
      await disposer.dispose()

      expect(cleanupFn).toHaveBeenCalledOnce()
    })
  })

  describe('日志注入', () => {
    it('应该在传入 log 时使用注入的日志出口，不再走 base logger', async () => {
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const logError = vi.fn()
      const error = new Error('Injected log error')

      const injected = new Disposer({ log: { error: logError }, label: 'resources' })
      injected.add(() => {
        throw error
      })

      await expect(injected.dispose()).resolves.toBeUndefined()

      expect(logError).toHaveBeenCalledOnce()
      expect(logError).toHaveBeenCalledWith({ error }, '[resources] cleanup failed')
      expect(loggerErrorSpy).not.toHaveBeenCalled()

      loggerErrorSpy.mockRestore()
    })

    it('标签应该出现在消息里（注入 log 且自定义 label）', async () => {
      const logError = vi.fn()
      const injected = new Disposer({ log: { error: logError }, label: 'middlewares' })

      injected.add(() => {
        throw new Error('boom')
      })

      await injected.dispose()

      expect(logError).toHaveBeenCalledWith(
        { error: expect.any(Error) },
        '[middlewares] cleanup failed',
      )
    })

    it('未传 log 时应该回退到 base logger', async () => {
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const error = new Error('Fallback error')

      const noLog = new Disposer({ label: 'routers' })
      noLog.add(() => {
        throw error
      })

      await noLog.dispose()

      expect(loggerErrorSpy).toHaveBeenCalledWith({ error }, '[routers] cleanup failed')

      loggerErrorSpy.mockRestore()
    })

    it('传入 log 时单个失败仍不阻断后续，且全部走注入出口', async () => {
      const logError = vi.fn()
      const first = vi.fn()
      const injected = new Disposer({ log: { error: logError }, label: 'services' })

      injected.add(first)
      injected.add(() => {
        throw new Error('boom')
      })

      await injected.dispose()

      expect(first).toHaveBeenCalledOnce()
      expect(logError).toHaveBeenCalledOnce()
    })
  })

  describe('实际使用场景', () => {
    it('应该能够清理事件监听器', async () => {
      const removeEventListener = vi.fn()
      const unsubscribe = vi.fn()
      
      disposer.add(removeEventListener)
      disposer.add(unsubscribe)

      await disposer.dispose()

      expect(removeEventListener).toHaveBeenCalled()
      expect(unsubscribe).toHaveBeenCalled()
    })

    it('应该能够清理定时器', async () => {
      const clearTimeout = vi.fn()
      const clearInterval = vi.fn()
      
      disposer.add(() => clearTimeout(123))
      disposer.add(() => clearInterval(456))

      await disposer.dispose()

      expect(clearTimeout).toHaveBeenCalledWith(123)
      expect(clearInterval).toHaveBeenCalledWith(456)
    })

    it('应该能够清理资源连接', async () => {
      const closeConnection = vi.fn()
      const releaseResource = vi.fn()
      
      disposer.add(() => closeConnection())
      disposer.add(() => releaseResource())

      await disposer.dispose()

      expect(closeConnection).toHaveBeenCalled()
      expect(releaseResource).toHaveBeenCalled()
    })

    it('应该与 EventEmitter 配合使用', async () => {
      // 模拟 EventEmitter 的使用
      const mockEventEmitter = {
        on: vi.fn().mockReturnValue(vi.fn()), // 返回 off 函数
        cleanup: vi.fn()
      }

      const offFunction1 = mockEventEmitter.on('event1', vi.fn())
      const offFunction2 = mockEventEmitter.on('event2', vi.fn())
      
      disposer.add(offFunction1)
      disposer.add(offFunction2)
      disposer.add(() => mockEventEmitter.cleanup())

      await disposer.dispose()

      expect(offFunction1).toHaveBeenCalled()
      expect(offFunction2).toHaveBeenCalled()
      expect(mockEventEmitter.cleanup).toHaveBeenCalled()
    })
  })

  describe('错误处理', () => {
    it('应该捕获并记录同步错误', async () => {
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const error = new Error('Sync error')
      
      disposer.add(() => {
        throw error
      })

      await disposer.dispose()

      expect(loggerErrorSpy).toHaveBeenCalledWith({ error }, '[disposer] cleanup failed')
      loggerErrorSpy.mockRestore()
    })

    it('应该处理不同类型的错误', async () => {
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
      
      disposer.add(() => {
        throw new TypeError('Type error')
      })
      disposer.add(() => {
        throw 'String error'
      })
      disposer.add(() => {
        throw { message: 'Object error' }
      })

      await disposer.dispose()

      expect(loggerErrorSpy).toHaveBeenCalledTimes(3)
      loggerErrorSpy.mockRestore()
    })

    it('应该捕获并记录异步错误', async () => {
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const asyncError = new Error('Async error')

      disposer.add(async () => {
        throw asyncError
      })

      await disposer.dispose()

      expect(loggerErrorSpy).toHaveBeenCalledWith({ error: asyncError }, '[disposer] cleanup failed')
      loggerErrorSpy.mockRestore()
    })
  })
})
