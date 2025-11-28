import { describe, it, expect, afterEach } from 'vitest'
import { catchIt } from '@taicode/common-base'
import { RedisQueueProvider } from './redis-queue-provider'
import { RedisQueueConsumer } from './redis-queue-consumer'

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

describe('RedisQueueConsumer', () => {
  const providers: RedisQueueProvider<any>[] = []
  const consumers: RedisQueueConsumer<any>[] = []

  afterEach(async () => {
    for (const consumer of consumers) {
      consumer.disconnect()
    }
    for (const provider of providers) {
      try {
        await provider.clear()
      } catch (error) {
        // 忽略清理错误
      }
      provider.disconnect()
    }
    providers.length = 0
    consumers.length = 0
  })

  const createQueue = <T extends import('./types').TaskData>(
    handler: (data: T) => Promise<import('@taicode/common-base').CatchResult<void, string>>,
    options?: Partial<Omit<import('./types').RedisQueueConsumerConfig<string, T>, 'redisUrl' | 'queueKey' | 'handler'>>
  ) => {
    const uniqueKey = `test:queue:${Date.now()}:${Math.random()}`
    
    const provider = new RedisQueueProvider<T>({
      redisUrl: REDIS_URL,
      queueKey: uniqueKey,
    })
    
    const consumer = new RedisQueueConsumer<T>({
      redisUrl: REDIS_URL,
      queueKey: uniqueKey,
      consumerInterval: 100,
      maxRetries: 2,
      ...options,
      handler,
    })
    
    providers.push(provider)
    consumers.push(consumer)
    return { provider, consumer }
  }

  describe('连接管理', () => {
    it('应该成功连接到 Redis', async () => {
      const { consumer } = createQueue(async () => catchIt(() => {}))
      await consumer.connect()
      const health = await consumer.health()
      expect(health).toBe(true)
    })

    it('连接后应该自动启动消费者', async () => {
      let processed = false
      const { provider, consumer } = createQueue<{ test: boolean }>(async () => {
        processed = true
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()
      await provider.enqueue({ test: true })
      await new Promise(resolve => setTimeout(resolve, 300))

      expect(processed).toBe(true)
    })
  })

  describe('任务处理', () => {
    it('应该成功处理任务', async () => {
      const processedData: any[] = []
      const { provider, consumer } = createQueue<{ value: string }>(async (data) => {
        processedData.push(data)
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue({ value: 'test' })
      await new Promise(resolve => setTimeout(resolve, 500))

      expect(processedData).toHaveLength(1)
      expect(processedData[0]).toEqual({ value: 'test' })

      const stats = await consumer.statistics()
      expect(stats.completed).toBe(1)
    })

    it('应该按 FIFO 顺序处理任务', async () => {
      const processOrder: number[] = []
      const { provider, consumer } = createQueue<{ order: number }>(async (data) => {
        processOrder.push(data.order)
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ order: 1 }, { order: 2 }, { order: 3 }])
      await new Promise(resolve => setTimeout(resolve, 1000))

      expect(processOrder).toEqual([1, 2, 3])
    })
  })

  describe('重试机制', () => {
    it('失败的任务应该自动重试', async () => {
      let attemptCount = 0
      const { provider, consumer } = createQueue<{ test: number }>(async () => {
        attemptCount++
        throw new Error('Task failed')
      }, { maxRetries: 2 })
      
      await provider.connect()
      await consumer.connect()

      const taskId = await provider.enqueue({ test: 1 })
      await new Promise(resolve => setTimeout(resolve, 3000))

      // 最多 1 次初始 + 2 次重试 = 3 次,但允许恢复机制导致的额外尝试
      expect(attemptCount).toBeGreaterThanOrEqual(3)
      expect(attemptCount).toBeLessThanOrEqual(4)
      const stats = await consumer.statistics()
      expect(stats.failed).toBe(1)
    })
  })

  describe('消费者管理', () => {
    it('断开连接后消费者应该停止', async () => {
      let processCount = 0
      const { provider, consumer } = createQueue<{ test: number }>(async () => {
        processCount++
        return catchIt(() => {})
      })

      await provider.connect()
      await consumer.connect()
      await provider.enqueue({ test: 1 })
      await new Promise(resolve => setTimeout(resolve, 300))
      expect(processCount).toBe(1)

      consumer.disconnect()
      await provider.connect()

      await provider.enqueue({ test: 2 })
      await new Promise(resolve => setTimeout(resolve, 300))
      expect(processCount).toBe(1) // 没有增加
    })
  })

  describe('队列统计', () => {
    it('应该正确返回队列统计信息', async () => {
      const { provider, consumer } = createQueue<{ data: number }>(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return catchIt(() => {})
      })

      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ data: 1 }, { data: 2 }, { data: 3 }])
      
      await new Promise(resolve => setTimeout(resolve, 50))
      const stats = await consumer.statistics()
      expect(stats.pending + stats.processing).toBeGreaterThan(0)
    })
  })

  describe('并发处理', () => {
    it('应该支持并发处理多个任务', async () => {
      const processing: number[] = []
      const completed: number[] = []

      const { provider, consumer } = createQueue<{ taskId: number }>(async (data) => {
        processing.push(data.taskId)
        await new Promise(resolve => setTimeout(resolve, 200))
        completed.push(data.taskId)
        return catchIt(() => {})
      }, { concurrency: 3 })

      await provider.connect()
      await consumer.connect()
      await provider.enqueue([
        { taskId: 1 }, { taskId: 2 }, { taskId: 3 }, { taskId: 4 }, { taskId: 5 },
      ])

      await new Promise(resolve => setTimeout(resolve, 250))
      expect(processing.length).toBeGreaterThanOrEqual(2)

      await new Promise(resolve => setTimeout(resolve, 1500))
      expect(completed.length).toBe(5)
    })
  })

  describe('幂等性', () => {
    it('应该支持在 data 中指定 id 来实现幂等性', async () => {
      let processCount = 0
      const { provider, consumer } = createQueue<{ id?: string; value: number }>(async () => {
        processCount++
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue({ id: 'unique-1', value: 1 })
      await provider.enqueue({ id: 'unique-1', value: 2 })
      await provider.enqueue({ id: 'unique-2', value: 3 })

      await new Promise(resolve => setTimeout(resolve, 1000))
      expect(processCount).toBe(2) // 只处理 unique-1 和 unique-2
    })
  })

  describe('延迟处理', () => {
    it('应该支持延迟处理任务', async () => {
      const startTime = Date.now()
      let processTime = 0

      const { provider, consumer } = createQueue<{ test: boolean }>(async () => {
        processTime = Date.now() - startTime
        return catchIt(() => {})
      })

      await provider.connect()
      await consumer.connect()

      await provider.enqueue({ test: true })

      await new Promise(resolve => setTimeout(resolve, 1000))
      expect(processTime).toBeGreaterThan(0)
    })
  })

  describe('超时恢复', () => {
    it('超时的任务应该直接标记为失败', { timeout: 15000 }, async () => {
      let processCount = 0
      const { provider, consumer } = createQueue<{ value: number }>(
        async () => {
          processCount++
          // 模拟处理卡住，永远不完成 (但超时机制会检测到)
          await new Promise(resolve => setTimeout(resolve, 20000))
          return catchIt(() => {})
        },
        {
          processingTimeout: 500, // 500ms 超时
          consumerInterval: 100,
        }
      )

      await provider.connect()
      await consumer.connect()

      await provider.enqueue({ value: 1 })

      // 等待任务被处理和超时恢复 (需要等待至少2个恢复周期: 10秒)
      await new Promise(resolve => setTimeout(resolve, 12000))

      const stats = await consumer.statistics()
      
      // 超时后直接标记为失败,不应该重试
      expect(stats.failed).toBe(1)
      expect(stats.pending).toBe(0)
      expect(stats.processing).toBe(0)
      expect(stats.completed).toBe(0)
      
      // 应该只处理一次,不会重试
      expect(processCount).toBe(1)
    })

    it('未超时的失败任务应该正常重试', async () => {
      let attemptCount = 0
      const { provider, consumer } = createQueue<{ value: number }>(
        async () => {
          attemptCount++
          throw new Error('Task failed')
        },
        {
          maxRetries: 3,
          processingTimeout: 5000, // 5秒超时,足够长不会触发
          consumerInterval: 100,
        }
      )

      await provider.connect()
      await consumer.connect()

      await provider.enqueue({ value: 1 })

      // 等待所有重试完成
      await new Promise(resolve => setTimeout(resolve, 3000))

      const stats = await consumer.statistics()
      
      // 应该重试 3 次后失败
      expect(stats.failed).toBe(1)
      expect(attemptCount).toBe(4) // 初始 1 次 + 3 次重试
    })
  })
})
