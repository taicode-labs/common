import { describe, it, expect, afterEach } from 'vitest'
import { catchIt, type CatchResult } from '@taicode/common-base'
import { RedisQueueProvider } from './redis-queue-provider.js'
import { RedisQueueConsumer } from './redis-queue-consumer.js'
import { dispatchQueueTask, waitQueueCompletion, clearQueue, getQueueTasks } from './test-helpers.js'
import type { RedisQueueConsumerConfig, RedisQueueRegistry } from './types.js'

// 为测试定义专用类型
type TestTaskData = {
  id?: string
  value?: number | string
  test?: boolean | string
  index?: number
  payload?: string
  order?: number
  taskId?: number
  message?: string
  name?: string
  shouldFail?: boolean
  step?: number
  real?: boolean
  nested?: { value: number }
  example?: string
  data?: unknown // 用于大数据测试
}

// 为测试注册队列类型
declare module './types.js' {
  interface RedisQueueRegistry {
    [key: `test:queue:${string}`]: TestTaskData
  }
}

// 集成测试：只在显式提供 REDIS_URL 时运行（CI 默认不启用，避免依赖本机 Redis）
const REDIS_URL = process.env.REDIS_URL ?? ''

describe.skipIf(REDIS_URL === '')('RedisQueueConsumer', () => {
  type QueueKey = keyof RedisQueueRegistry
  const providers: RedisQueueProvider<RedisQueueRegistry, QueueKey>[] = []
  const consumers: RedisQueueConsumer<RedisQueueRegistry, QueueKey>[] = []

  afterEach(async () => {
    for (const consumer of consumers) {
      await clearQueue(consumer)
      await consumer.disconnect()
    }
    for (const provider of providers) {
      provider.disconnect()
    }
    providers.length = 0
    consumers.length = 0
  })

  const createQueue = (handler: (data: TestTaskData) => Promise<CatchResult<void, string>>, options?: Partial<Omit<RedisQueueConsumerConfig<TestTaskData>, 'redisUrl' | 'queueKey' | 'handler'>>) => {
    const uniqueKey = `test:queue:${Date.now()}:${Math.random()}` as keyof RedisQueueRegistry
    
    const provider = new RedisQueueProvider(uniqueKey, {
      redisUrl: REDIS_URL,
    })
    
    const consumer = new RedisQueueConsumer(uniqueKey, {
      redisUrl: REDIS_URL,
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
      const { provider, consumer } = createQueue(async () => {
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
      const processedData: TestTaskData[] = []
      const { provider, consumer } = createQueue(async (data) => {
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

    it('应该能够使用 dispatchQueueTask 立即处理任务', async () => {
      const processedData: TestTaskData[] = []
      const { provider, consumer } = createQueue(async (data) => {
        processedData.push(data)
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()

      const taskIds = await provider.enqueue([{ value: 1 }, { value: 2 }, { value: 3 }])
      
      // 使用 dispatchQueueTask 立即处理任务
      await dispatchQueueTask(consumer, taskIds)

      expect(processedData).toHaveLength(3)
      expect(processedData.map(d => d.value)).toEqual([1, 2, 3])

      const stats = await consumer.statistics()
      expect(stats.completed).toBe(3)
    })

    it('应该按 FIFO 顺序处理任务', async () => {
      const processOrder: number[] = []
      const { provider, consumer } = createQueue(async (data) => {
        if (data.order !== undefined) {
          processOrder.push(data.order)
        }
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ order: 1 }, { order: 2 }, { order: 3 }])
      await new Promise(resolve => setTimeout(resolve, 1000))

      expect(processOrder).toEqual([1, 2, 3])
    })

    it('应该能够使用 waitQueueCompletion 等待队列完成', async () => {
      const { provider, consumer } = createQueue(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return catchIt(() => {})
      })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ test: 1 }, { test: 2 }, { test: 3 }])
      
      // 等待所有任务完成
      await waitQueueCompletion(
        consumer,
        stats => stats.pending === 0 && stats.processing === 0 && stats.completed === 3
      )

      const stats = await consumer.statistics()
      expect(stats.completed).toBe(3)
    })

    it('应该能够使用 getQueueTasks 获取任务详情', async () => {
      const { provider, consumer } = createQueue(async () => catchIt(() => {}))
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue([{ name: 'task1' }, { name: 'task2' }])
      
      // 获取待处理任务
      const pendingTasks = await getQueueTasks(provider, 'pending')
      expect(pendingTasks).toHaveLength(2)
      expect(pendingTasks.map(t => t.data.name).sort()).toEqual(['task1', 'task2'])
      
      // 等待任务完成
      await waitQueueCompletion(consumer, stats => stats.completed === 2)
      
      // 获取已完成任务
      const completedTasks = await getQueueTasks(provider, 'completed')
      expect(completedTasks).toHaveLength(2)
      expect(completedTasks.every(t => t.status === 'completed')).toBe(true)
    })
  })

  describe('重试机制', () => {
    it('失败的任务应该自动重试', async () => {
      let attemptCount = 0
      const { provider, consumer } = createQueue(async () => {
        attemptCount++
        throw new Error('Task failed')
      }, { maxRetries: 2 })
      
      await provider.connect()
      await consumer.connect()

      await provider.enqueue({ test: 1 })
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
      const { provider, consumer } = createQueue(async () => {
        processCount++
        return catchIt(() => {})
      })

      await provider.connect()
      await consumer.connect()
      await provider.enqueue({ test: 1 })
      await new Promise(resolve => setTimeout(resolve, 300))
      expect(processCount).toBe(1)

      await consumer.disconnect()
      await provider.connect()

      await provider.enqueue({ test: 2 })
      await new Promise(resolve => setTimeout(resolve, 300))
      expect(processCount).toBe(1) // 没有增加
    })

    it('disconnect 应该等待正在处理的任务完成', async () => {
      const processedTasks: number[] = []
      let processingTask: number | null = null
      
      const { provider, consumer } = createQueue(async (data) => {
        processingTask = data.taskId || 0
        await new Promise(resolve => setTimeout(resolve, 500)) // 模拟长时间处理
        processedTasks.push(data.taskId || 0)
        processingTask = null
        return catchIt(() => {})
      })

      await provider.connect()
      await consumer.connect()
      
      // 添加一个任务
      await provider.enqueue({ taskId: 1 })
      
      // 等待任务开始处理
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(processingTask).toBe(1)
      expect(processedTasks).toHaveLength(0)
      
      // 调用 disconnect，应该等待任务完成
      const disconnectPromise = consumer.disconnect()
      
      // 此时任务应该还在处理中
      expect(processingTask).toBe(1)
      
      // 等待 disconnect 完成
      await disconnectPromise
      
      // disconnect 完成后，任务应该已经处理完成
      expect(processingTask).toBe(null)
      expect(processedTasks).toHaveLength(1)
      expect(processedTasks[0]).toBe(1)
    })
  })

  describe('队列统计', () => {
    it('应该正确返回队列统计信息', async () => {
      const { provider, consumer } = createQueue(async () => {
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

      const { provider, consumer } = createQueue(async (data) => {
        if (data.taskId !== undefined) {
          processing.push(data.taskId)
        }
        await new Promise(resolve => setTimeout(resolve, 200))
        if (data.taskId !== undefined) {
          completed.push(data.taskId)
        }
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
      const { provider, consumer } = createQueue(async () => {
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

      const { provider, consumer } = createQueue(async () => {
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
      const { provider, consumer } = createQueue(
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
      const { provider, consumer } = createQueue(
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
