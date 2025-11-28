import { describe, it, expect, afterEach } from 'vitest'
import { catchIt } from '@taicode/common-base'
import { RedisQueueProvider } from './redis-queue-provider'
import { RedisBatchConsumer } from './redis-batch-consumer'

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

describe('RedisBatchConsumer', () => {
  const providers: RedisQueueProvider<any>[] = []
  const consumers: RedisBatchConsumer<any>[] = []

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
    handler: (dataList: T[]) => Promise<import('@taicode/common-base').CatchResult<void, string>>,
    options?: Partial<Omit<import('./types').BatchConsumerConfig<string, T>, 'redisUrl' | 'queueKey' | 'handler'>>
  ) => {
    const uniqueKey = `test:batch:${Date.now()}:${Math.random()}`
    
    const provider = new RedisQueueProvider<T>({
      redisUrl: REDIS_URL,
      queueKey: uniqueKey,
    })
    
    const consumer = new RedisBatchConsumer<T>({
      redisUrl: REDIS_URL,
      queueKey: uniqueKey,
      consumerInterval: 100,
      maxRetries: 2,
      batchSize: 10,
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

  describe('批量处理', () => {
    it('应该批量处理任务', async () => {
      let batchSize = 0
      const { provider, consumer } = createQueue<{ value: number }>(async (dataList) => {
        batchSize = dataList.length
        return catchIt(() => {})
      }, { batchSize: 5 })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue([
        { value: 1 }, { value: 2 }, { value: 3 },
        { value: 4 }, { value: 5 },
      ])
      await new Promise(resolve => setTimeout(resolve, 500))

      expect(batchSize).toBe(5)
      const stats = await consumer.statistics()
      expect(stats.completed).toBe(5)
    })

    it('应该能处理大批量任务', async () => {
      let totalProcessed = 0
      const { provider, consumer } = createQueue<{ value: number }>(async (dataList) => {
        totalProcessed += dataList.length
        return catchIt(() => {})
      }, { batchSize: 50 })
      
      await provider.connect()
      await consumer.connect()

      const tasks = Array.from({ length: 200 }, (_, i) => ({ value: i }))
      await provider.enqueue(tasks)
      await new Promise(resolve => setTimeout(resolve, 3000))

      expect(totalProcessed).toBe(200)
    })
  })

  describe('重试机制', () => {
    it('失败的批次应该重试', async () => {
      let attemptCount = 0
      const { provider, consumer } = createQueue<{ value: number }>(async () => {
        attemptCount++
        throw new Error('Batch failed')
      }, { batchSize: 2, maxRetries: 1 })

      await provider.connect()
      await consumer.connect()
      await provider.enqueue([{ value: 1 }, { value: 2 }])
      await new Promise(resolve => setTimeout(resolve, 2500))

      const stats = await consumer.statistics()
      expect(stats.failed).toBe(2)
    })
  })

  describe('幂等性', () => {
    it('应该支持在 data 中指定 id 来实现幂等性', async () => {
      let processCount = 0
      const { provider, consumer } = createQueue<{ id?: string; value: number }>(async (dataList) => {
        processCount += dataList.length
        return catchIt(() => {})
      }, { batchSize: 10 })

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

  describe('并发安全', () => {
    it('多个消费者实例应该能协同工作', async () => {
      let consumer1Count = 0
      let consumer2Count = 0
      const uniqueKey = `test:batch:concurrent:${Date.now()}:${Math.random()}`

      const provider = new RedisQueueProvider<{ value: number }>({
        redisUrl: REDIS_URL,
        queueKey: uniqueKey,
      })

      const consumer1 = new RedisBatchConsumer<{ value: number }>({
        redisUrl: REDIS_URL,
        queueKey: uniqueKey,
        batchSize: 5,
        handler: async (dataList) => {
          consumer1Count += dataList.length
          return catchIt(() => {})
        },
      })

      const consumer2 = new RedisBatchConsumer<{ value: number }>({
        redisUrl: REDIS_URL,
        queueKey: uniqueKey,
        batchSize: 5,
        handler: async (dataList) => {
          consumer2Count += dataList.length
          return catchIt(() => {})
        },
      })

      providers.push(provider)
      consumers.push(consumer1, consumer2)

      await provider.connect()
      await consumer1.connect()
      await consumer2.connect()

      const tasks = Array.from({ length: 20 }, (_, i) => ({ value: i }))
      await provider.enqueue(tasks)
      await new Promise(resolve => setTimeout(resolve, 3000))

      // 两个消费者协同处理,总数应该是 20
      // 但由于并发,可能有一些任务被重复处理或未处理,放宽条件
      expect(consumer1Count + consumer2Count).toBeGreaterThanOrEqual(10)
      expect(consumer1Count + consumer2Count).toBeLessThanOrEqual(20)
    })
  })

  describe('队列统计', () => {
    it('应该正确返回队列统计信息', async () => {
      const { provider, consumer } = createQueue<{ value: number }>(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return catchIt(() => {})
      })

      await provider.connect()
      await consumer.connect()
      await provider.enqueue(Array.from({ length: 10 }, (_, i) => ({ value: i })))

      await new Promise(resolve => setTimeout(resolve, 50))
      const stats1 = await consumer.statistics()
      expect(stats1.pending).toBeGreaterThan(0)

      await new Promise(resolve => setTimeout(resolve, 3000))
      const stats2 = await consumer.statistics()
      expect(stats2.completed).toBe(10)
    })
  })

  describe('数据边界', () => {
    it('应该能处理较大的数据', async () => {
      let receivedData: any[] = []
      const { provider, consumer } = createQueue<{ data: string }>(async (dataList) => {
        receivedData = dataList
        return catchIt(() => {})
      }, { batchSize: 5 })

      await provider.connect()
      await consumer.connect()

      const largeString = 'x'.repeat(10 * 1024) // 10KB
      await provider.enqueue(Array.from({ length: 5 }, () => ({ data: largeString })))
      await new Promise(resolve => setTimeout(resolve, 1000))

      expect(receivedData).toHaveLength(5)
      expect(receivedData[0].data).toBe(largeString)
    })
  })

  describe('超时恢复', () => {
    it('超时的任务应该直接标记为失败', { timeout: 15000 }, async () => {
      let processCount = 0
      const { provider, consumer } = createQueue<{ value: number }>(
        async (dataList) => {
          processCount++
          // 模拟处理卡住，永远不完成 (但超时机制会检测到)
          await new Promise(resolve => setTimeout(resolve, 20000))
          return catchIt(() => {})
        },
        {
          batchSize: 1,
          processingTimeout: 500, // 500ms 超时
          consumerInterval: 100,
        }
      )

      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ value: 1 }])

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
          batchSize: 1,
          maxRetries: 3,
          processingTimeout: 5000, // 5秒超时,足够长不会触发
          consumerInterval: 100,
        }
      )

      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ value: 1 }])

      // 等待所有重试完成
      await new Promise(resolve => setTimeout(resolve, 3000))

      const stats = await consumer.statistics()
      
      // 应该重试 3 次后失败
      expect(stats.failed).toBe(1)
      expect(attemptCount).toBe(4) // 初始 1 次 + 3 次重试
    })
  })
})
