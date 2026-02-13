import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from './event-emitter.js'

// 定义测试用的事件类型
interface TestEvents {
  'user-login': { userId: string; timestamp: number }
  'user-logout': { userId: string }
  'data-update': string
  'error': Error
}

describe('EventEmitter', () => {
  let emitter: EventEmitter<TestEvents>

  beforeEach(() => {
    emitter = new EventEmitter<TestEvents>()
  })

  describe('on 方法', () => {
    it('应该注册监听器并返回一个关闭函数', () => {
      const listener = vi.fn()
      const off = emitter.on('data-update', listener)
      
      expect(typeof off).toBe('function')
      
      emitter.emit('data-update', 'test data')
      expect(listener).toHaveBeenCalledWith('test data')
    })

    it('应该为同一事件注册多个监听器', () => {
      const listener1 = vi.fn()
      const listener2 = vi.fn()
      
      emitter.on('data-update', listener1)
      emitter.on('data-update', listener2)
      
      emitter.emit('data-update', 'test data')
      
      expect(listener1).toHaveBeenCalledWith('test data')
      expect(listener2).toHaveBeenCalledWith('test data')
    })

    it('应该允许同一监听器被多次注册', () => {
      const listener = vi.fn()
      
      emitter.on('data-update', listener)
      emitter.on('data-update', listener)
      
      emitter.emit('data-update', 'test data')
      
      expect(listener).toHaveBeenCalledTimes(2)
    })
  })

  describe('off 方法', () => {
    it('应该移除特定的监听器', () => {
      const listener1 = vi.fn()
      const listener2 = vi.fn()
      
      emitter.on('data-update', listener1)
      emitter.on('data-update', listener2)
      
      emitter.off('data-update', listener1)
      emitter.emit('data-update', 'test data')
      
      expect(listener1).not.toHaveBeenCalled()
      expect(listener2).toHaveBeenCalledWith('test data')
    })

    it('应该在没有提供特定监听器时移除所有监听器', () => {
      const listener1 = vi.fn()
      const listener2 = vi.fn()
      
      emitter.on('data-update', listener1)
      emitter.on('data-update', listener2)
      
      emitter.off('data-update')
      emitter.emit('data-update', 'test data')
      
      expect(listener1).not.toHaveBeenCalled()
      expect(listener2).not.toHaveBeenCalled()
    })

    it('应该优雅地处理移除不存在的监听器', () => {
      const listener = vi.fn()
      
      // 不应该抛出错误
      expect(() => {
        emitter.off('data-update', listener)
      }).not.toThrow()
    })

    it('应该与 on 方法返回的 off 函数配合使用', () => {
      const listener = vi.fn()
      const off = emitter.on('data-update', listener)
      
      off()
      emitter.emit('data-update', 'test data')
      
      expect(listener).not.toHaveBeenCalled()
    })
  })

  describe('emit 方法', () => {
    it('应该用正确的数据调用所有注册的监听器', () => {
      const listener1 = vi.fn()
      const listener2 = vi.fn()
      const testData = { userId: 'user123', timestamp: Date.now() }
      
      emitter.on('user-login', listener1)
      emitter.on('user-login', listener2)
      
      emitter.emit('user-login', testData)
      
      expect(listener1).toHaveBeenCalledWith(testData)
      expect(listener2).toHaveBeenCalledWith(testData)
    })

    it('应该优雅地处理没有监听器的事件', () => {
      expect(() => {
        emitter.emit('data-update', 'test data')
      }).not.toThrow()
    })

    it('应该处理抛出错误的监听器', () => {
      const goodListener = vi.fn()
      const badListener = vi.fn(() => {
        throw new Error('Listener error')
      })
      
      emitter.on('data-update', goodListener)
      emitter.on('data-update', badListener)
      
      expect(() => {
        emitter.emit('data-update', 'test data')
      }).toThrow('Listener error')
      
      expect(goodListener).toHaveBeenCalledWith('test data')
    })

    it('应该创建监听器数组的副本以避免并发修改问题', () => {
      const listeners: Array<() => void> = []
      
      // 创建一个监听器，它会在执行时移除自己
      const selfRemovingListener = () => {
        emitter.off('data-update', selfRemovingListener)
      }
      
      // 创建其他监听器
      const otherListener = vi.fn()
      
      emitter.on('data-update', selfRemovingListener)
      emitter.on('data-update', otherListener)
      
      // 发射事件，这应该不会导致问题
      expect(() => {
        emitter.emit('data-update', 'test data')
      }).not.toThrow()
      
      expect(otherListener).toHaveBeenCalledWith('test data')
    })
  })

  describe('once 方法', () => {
    it('应该注册一个只触发一次的监听器', () => {
      const listener = vi.fn()
      
      emitter.once('data-update', listener)
      
      emitter.emit('data-update', 'first call')
      emitter.emit('data-update', 'second call')
      
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledWith('first call')
    })

    it('应该处理复杂的事件数据', () => {
      const listener = vi.fn()
      const testData = { userId: 'user123', timestamp: Date.now() }
      
      emitter.once('user-login', listener)
      
      emitter.emit('user-login', testData)
      emitter.emit('user-login', { userId: 'user456', timestamp: Date.now() })
      
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledWith(testData)
    })
  })

  describe('cleanup 方法', () => {
    it('应该移除所有监听器', () => {
      const listener1 = vi.fn()
      const listener2 = vi.fn()
      
      emitter.on('data-update', listener1)
      emitter.on('user-login', listener2)
      
      emitter.cleanup()
      
      emitter.emit('data-update', 'test data')
      emitter.emit('user-login', { userId: 'user123', timestamp: Date.now() })
      
      expect(listener1).not.toHaveBeenCalled()
      expect(listener2).not.toHaveBeenCalled()
    })
  })

  describe('方法绑定', () => {
    it('应该将方法正确绑定到实例', () => {
      const { on, off, once, emit, cleanup } = emitter
      
      const listener = vi.fn()
      
      // 这些方法应该可以独立调用而不丢失上下文
      expect(() => {
        on('data-update', listener)
        emit('data-update', 'test data')
        off('data-update', listener)
        once('data-update', listener)
        cleanup()
      }).not.toThrow()
      
      expect(listener).toHaveBeenCalledWith('test data')
    })
  })

  describe('类型安全', () => {
    it('应该处理不同的事件类型', () => {
      const loginListener = vi.fn()
      const logoutListener = vi.fn()
      const errorListener = vi.fn()
      
      emitter.on('user-login', loginListener)
      emitter.on('user-logout', logoutListener)
      emitter.on('error', errorListener)
      
      emitter.emit('user-login', { userId: 'user123', timestamp: Date.now() })
      emitter.emit('user-logout', { userId: 'user123' })
      emitter.emit('error', new Error('Test error'))
      
      expect(loginListener).toHaveBeenCalledWith({ userId: 'user123', timestamp: expect.any(Number) })
      expect(logoutListener).toHaveBeenCalledWith({ userId: 'user123' })
      expect(errorListener).toHaveBeenCalledWith(expect.any(Error))
    })
  })
})
