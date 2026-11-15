import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { BatchingBuffer } from './batching-buffer.js'

describe('BatchingBuffer', () => {
  let batchProcessor: ReturnType<typeof vi.fn>
  let itemProcessor: ReturnType<typeof vi.fn>

  beforeEach(() => {
    batchProcessor = vi.fn()
    itemProcessor = vi.fn()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  describe('构造函数', () => {
    it('应该正确初始化批量处理模式', () => {
      const buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 10,
        flushInterval: 5000
      })

      expect(buffer.size).toBe(0)
      expect(buffer.isEmpty).toBe(true)
      expect(buffer.destroyed).toBe(false)
    })

    it('应该正确初始化单个处理模式', () => {
      const buffer = new BatchingBuffer({
        itemProcessor: itemProcessor,
        bufferSize: 5,
        flushInterval: 3000
      })

      expect(buffer.size).toBe(0)
      expect(buffer.isEmpty).toBe(true)
      expect(buffer.destroyed).toBe(false)
    })

    it('应该使用默认配置', () => {
      const buffer = new BatchingBuffer({
        batchProcessor: batchProcessor
      })

      expect(buffer.size).toBe(0)
      expect(buffer.isEmpty).toBe(true)
    })

    it('应该在没有提供处理器时抛出错误', () => {
      expect(() => {
        new BatchingBuffer({})
      }).toThrow('必须提供 batchProcessor 或 itemProcessor 其中之一')
    })

    it('应该在同时提供两个处理器时抛出错误', () => {
      expect(() => {
        new BatchingBuffer({
          batchProcessor: batchProcessor,
          itemProcessor: itemProcessor
        })
      }).toThrow('只能选择 batchProcessor 或 itemProcessor 中的一个')
    })

    it('应该在 bufferSize 无效时抛出错误', () => {
      expect(() => {
        new BatchingBuffer({
          batchProcessor: batchProcessor,
          bufferSize: 0
        })
      }).toThrow('bufferSize 必须大于 0')

      expect(() => {
        new BatchingBuffer({
          batchProcessor: batchProcessor,
          bufferSize: -1
        })
      }).toThrow('bufferSize 必须大于 0')
    })

    it('应该在 flushInterval 无效时抛出错误', () => {
      expect(() => {
        new BatchingBuffer({
          batchProcessor: batchProcessor,
          flushInterval: 0
        })
      }).toThrow('flushInterval 必须大于 0')

      expect(() => {
        new BatchingBuffer({
          batchProcessor: batchProcessor,
          flushInterval: -1
        })
      }).toThrow('flushInterval 必须大于 0')
    })
  })

  describe('批量处理模式', () => {
    let buffer: BatchingBuffer<string>

    beforeEach(() => {
      buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 3,
        flushInterval: 1000
      })
    })

    afterEach(async () => {
      await buffer.destroy()
    })

    it('应该在达到缓冲区大小时触发批量处理', () => {
      buffer.add('item1')
      buffer.add('item2')
      expect(batchProcessor).not.toHaveBeenCalled()

      buffer.add('item3')

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith(['item1', 'item2', 'item3'])
      expect(buffer.size).toBe(0)
    })

    it('应该在时间间隔到达时触发批量处理', async () => {
      buffer.add('item1')
      buffer.add('item2')
      expect(batchProcessor).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1000)
      await vi.runAllTimersAsync()

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith(['item1', 'item2'])
      expect(buffer.size).toBe(0)
    })

    it('应该支持手动刷新', async () => {
      buffer.add('item1')
      buffer.add('item2')

      await buffer.flush()

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith(['item1', 'item2'])
      expect(buffer.size).toBe(0)
    })

    it('应该支持批量添加数据', () => {
      buffer.addBatch(['item1', 'item2', 'item3', 'item4', 'item5'])

      expect(batchProcessor).toHaveBeenCalledTimes(2)
      expect(batchProcessor).toHaveBeenNthCalledWith(1, ['item1', 'item2', 'item3'])
      expect(batchProcessor).toHaveBeenNthCalledWith(2, ['item4', 'item5'])
      expect(buffer.size).toBe(0)
    })

    it('应该正确处理处理器异常', () => {
      const error = new Error('处理失败')
      batchProcessor.mockImplementationOnce(() => {
        throw error
      })

      buffer.add('item1')
      buffer.add('item2')
      
      expect(() => {
        buffer.add('item3')
      }).toThrow('处理失败')
      
      // 数据应该重新放回缓冲区
      expect(buffer.size).toBe(3)
    })
  })

  describe('单个处理模式', () => {
    let buffer: BatchingBuffer<string>

    beforeEach(() => {
      buffer = new BatchingBuffer({
        itemProcessor: itemProcessor,
        bufferSize: 3,
        flushInterval: 1000
      })
    })

    afterEach(async () => {
      await buffer.destroy()
    })

    it('应该在达到缓冲区大小时触发单个处理', () => {
      buffer.add('item1')
      buffer.add('item2')
      expect(itemProcessor).not.toHaveBeenCalled()

      buffer.add('item3')

      expect(itemProcessor).toHaveBeenCalledTimes(3)
      expect(itemProcessor).toHaveBeenNthCalledWith(1, 'item1')
      expect(itemProcessor).toHaveBeenNthCalledWith(2, 'item2')
      expect(itemProcessor).toHaveBeenNthCalledWith(3, 'item3')
      expect(buffer.size).toBe(0)
    })

    it('应该在时间间隔到达时触发单个处理', async () => {
      buffer.add('item1')
      buffer.add('item2')
      expect(itemProcessor).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1000)
      await vi.runAllTimersAsync()

      expect(itemProcessor).toHaveBeenCalledTimes(2)
      expect(itemProcessor).toHaveBeenNthCalledWith(1, 'item1')
      expect(itemProcessor).toHaveBeenNthCalledWith(2, 'item2')
      expect(buffer.size).toBe(0)
    })

    it('应该正确处理单个处理器异常', () => {
      const error = new Error('单个处理失败')
      itemProcessor.mockImplementationOnce(() => {
        throw error
      })

      buffer.add('item1')
      buffer.add('item2')
      
      expect(() => {
        buffer.add('item3')
      }).toThrow('单个处理失败')
      
      // 数据应该重新放回缓冲区
      expect(buffer.size).toBe(3)
    })
  })

  describe('缓冲区状态', () => {
    let buffer: BatchingBuffer<number>

    beforeEach(() => {
      buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 5,
        flushInterval: 2000
      })
    })

    afterEach(async () => {
      await buffer.destroy()
    })

    it('应该正确报告缓冲区大小', () => {
      expect(buffer.size).toBe(0)
      expect(buffer.isEmpty).toBe(true)

      buffer.add(1)
      expect(buffer.size).toBe(1)
      expect(buffer.isEmpty).toBe(false)

      buffer.add(2)
      buffer.add(3)
      expect(buffer.size).toBe(3)
      expect(buffer.isEmpty).toBe(false)
    })

    it('应该正确报告距离上次刷新的时间', async () => {
      buffer.add(1)
      
      vi.advanceTimersByTime(500)
      expect(buffer.timeSinceLastFlush).toBeGreaterThanOrEqual(500)
      
      await buffer.flush()
      expect(buffer.timeSinceLastFlush).toBeLessThan(100)
    })
  })

  describe('复位功能', () => {
    let buffer: BatchingBuffer<string>

    beforeEach(() => {
      buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 5,
        flushInterval: 1000
      })
    })

    afterEach(() => {
      buffer.reset()
    })

    it('应该丢弃待处理数据，不调用处理器', () => {
      buffer.add('item1')
      buffer.add('item2')

      buffer.reset()

      expect(buffer.size).toBe(0)
      expect(buffer.isEmpty).toBe(true)
      expect(buffer.destroyed).toBe(false)
      expect(batchProcessor).not.toHaveBeenCalled()
    })

    it('应该停止定时器，之后仍可继续添加与刷新', async () => {
      buffer.add('stale')
      buffer.reset()

      // 原来的定时器已经清掉：即使时间走到间隔点也不会处理旧数据
      vi.advanceTimersByTime(2000)
      expect(batchProcessor).not.toHaveBeenCalled()

      buffer.add('fresh')
      await buffer.flush()

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith(['fresh'])
    })

    it('不应复活已销毁的实例', async () => {
      await buffer.destroy(false)

      buffer.reset()

      expect(buffer.destroyed).toBe(true)
      expect(() => buffer.add('item')).toThrow('BatchingBuffer 已被销毁，不能添加新数据')
    })
  })

  describe('销毁功能', () => {
    let buffer: BatchingBuffer<string>

    beforeEach(() => {
      buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 5,
        flushInterval: 1000
      })
    })

    it('应该在销毁时处理剩余数据', async () => {
      buffer.add('item1')
      buffer.add('item2')

      await buffer.destroy()

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith(['item1', 'item2'])
      expect(buffer.destroyed).toBe(true)
      expect(buffer.size).toBe(0)
    })

    it('应该在销毁时丢弃剩余数据（如果指定）', async () => {
      buffer.add('item1')
      buffer.add('item2')

      await buffer.destroy(false)

      expect(batchProcessor).not.toHaveBeenCalled()
      expect(buffer.destroyed).toBe(true)
      expect(buffer.size).toBe(0)
    })

    it('应该在销毁后拒绝添加新数据', async () => {
      await buffer.destroy()

      expect(() => {
        buffer.add('item1')
      }).toThrow('BatchingBuffer 已被销毁，不能添加新数据')

      expect(() => {
        buffer.addBatch(['item1', 'item2'])
      }).toThrow('BatchingBuffer 已被销毁，不能添加新数据')
    })

    it('应该支持重复销毁', async () => {
      await buffer.destroy()
      await buffer.destroy()

      expect(buffer.destroyed).toBe(true)
    })
  })

  describe('自动刷新配置', () => {
    it('应该在 autoFlush=false 时不自动启动定时器', async () => {
      const buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 5,
        flushInterval: 1000,
        autoFlush: false
      })

      buffer.add('item1')
      buffer.add('item2')

      vi.advanceTimersByTime(2000)
      await vi.runAllTimersAsync()

      expect(batchProcessor).not.toHaveBeenCalled()
      expect(buffer.size).toBe(2)

      await buffer.destroy()
    })

    it('应该在 autoFlush=false 时仍支持基于大小的触发', async () => {
      const buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 2,
        flushInterval: 1000,
        autoFlush: false
      })

      buffer.add('item1')
      buffer.add('item2')
      await vi.runAllTimersAsync()

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith(['item1', 'item2'])

      await buffer.destroy()
    })
  })

  describe('复杂数据类型', () => {
    interface TestData {
      id: number
      name: string
    }

    let buffer: BatchingBuffer<TestData>

    beforeEach(() => {
      buffer = new BatchingBuffer({
        batchProcessor: batchProcessor,
        bufferSize: 2,
        flushInterval: 1000
      })
    })

    afterEach(async () => {
      await buffer.destroy()
    })

    it('应该正确处理复杂对象', async () => {
      const data1: TestData = { id: 1, name: 'test1' }
      const data2: TestData = { id: 2, name: 'test2' }

      buffer.add(data1)
      buffer.add(data2)
      await vi.runAllTimersAsync()

      expect(batchProcessor).toHaveBeenCalledTimes(1)
      expect(batchProcessor).toHaveBeenCalledWith([data1, data2])
    })
  })

  describe('异步处理器', () => {
    let asyncBatchProcessor: ReturnType<typeof vi.fn>
    let asyncItemProcessor: ReturnType<typeof vi.fn>

    beforeEach(() => {
      asyncBatchProcessor = vi.fn().mockImplementation(async (items) => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return `处理了 ${items.length} 个项目`
      })

      asyncItemProcessor = vi.fn().mockImplementation(async (item) => {
        await new Promise(resolve => setTimeout(resolve, 50))
        return `处理了项目: ${item}`
      })
    })

    it('应该正确处理异步批量处理器', () => {
      const buffer = new BatchingBuffer({
        batchProcessor: asyncBatchProcessor,
        bufferSize: 2,
        flushInterval: 1000
      })

      buffer.add('item1')
      buffer.add('item2')

      expect(asyncBatchProcessor).toHaveBeenCalledTimes(1)
      expect(asyncBatchProcessor).toHaveBeenCalledWith(['item1', 'item2'])

      buffer.destroy()
    })

    it('应该正确处理异步单个处理器', () => {
      const buffer = new BatchingBuffer({
        itemProcessor: asyncItemProcessor,
        bufferSize: 2,
        flushInterval: 1000
      })

      buffer.add('item1')
      buffer.add('item2')

      expect(asyncItemProcessor).toHaveBeenCalledTimes(2)
      expect(asyncItemProcessor).toHaveBeenNthCalledWith(1, 'item1')
      expect(asyncItemProcessor).toHaveBeenNthCalledWith(2, 'item2')

      buffer.destroy()
    })
  })
})
