import { describe, it, expect, afterEach } from 'vitest'
import { catchIt } from '@taicode/common-base'
import { BatchRedisQueue } from './batch-redis-queue'

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

describe('BatchRedisQueue', () => {
  const queues: BatchRedisQueue<any>[] = []

  afterEach(async () => {
    for (const queue of queues) {
      try {
        await queue.clear()
      } catch (error) {
        // 忽略清理错误
      }
      queue.disconnect()
    }
    queues.length = 0
  })

  const createQueue = <T extends Record<string, unknown>>(
    handler: (dataList: T[]) => Promise<import('@taicode/common-base').CatchResult<void, string>>,
    options?: Partial<Omit<import('./types').BatchTaskQueueConfig<T>, 'redisUrl' | 'queueKey' | 'handler'>>
  ) => {
    const uniqueKey = `test:batch:${Date.now()}:${Math.random()}`
    const queue = new BatchRedisQueue<T>({
      redisUrl: REDIS_URL,
      queueKey: uniqueKey,
      batchSize: 5,
      consumerInterval: 100,
      maxRetries: 2,
      ...options,
      handler,
    })
    queues.push(queue)
    return queue
  }

  describe('连接管理', () => {
    it('应该能够成功连接和断开 Redis', async () => {
      const queue = createQueue(async () => catchIt(() => {}))
      await queue.connect()
      
      const health = await queue.health()
      expect(health).toBe(true)
      
      queue.disconnect()
    })
  })

  describe('批量任务处理', () => {
    it('应该批量处理任务', async () => {
      const processedBatches: number[][] = []
      const queue = createQueue<{ value: number }>(async (dataList) => {
        processedBatches.push(dataList.map(d => d.value))
        return catchIt(() => {})
      })

      await queue.connect()
      await queue.enqueue(Array.from({ length: 10 }, (_, i) => ({ value: i })))
      await new Promise(resolve => setTimeout(resolve, 2500))

      expect(processedBatches.length).toBe(2) // 2 批，每批 5 个
      expect(processedBatches[0].length).toBe(5)
      expect(processedBatches[1].length).toBe(5)
    })

    it('应该能够处理大量任务', async () => {
      let processedCount = 0
      const queue = createQueue<{ value: number }>(async (dataList) => {
        processedCount += dataList.length
        return catchIt(() => {})
      }, { batchSize: 50 })

      await queue.connect()
      await queue.enqueue(Array.from({ length: 200 }, (_, i) => ({ value: i })))
      await new Promise(resolve => setTimeout(resolve, 6000))

      expect(processedCount).toBe(200)
    }, 10000)
  })

  describe('错误处理和重试', () => {
    it('失败的批次应该自动重试', async () => {
      let attemptCount = 0
      const queue = createQueue<{ value: number }>(async () => {
        attemptCount++
        if (attemptCount < 2) {
          throw new Error('Simulated batch failure')
        }
        return catchIt(() => {})
      }, { batchSize: 3 })

      await queue.connect()
      await queue.enqueue([{ value: 1 }, { value: 2 }])
      await new Promise(resolve => setTimeout(resolve, 3000))

      expect(attemptCount).toBe(2)
    })

    it('超过最大重试次数应该标记为失败', async () => {
      const queue = createQueue<{ value: number }>(async () => {
        throw new Error('Always fails')
      }, { batchSize: 2, maxRetries: 1 })

      await queue.connect()
      await queue.enqueue([{ value: 1 }, { value: 2 }])
      await new Promise(resolve => setTimeout(resolve, 2500))

      const stats = await queue.statistics()
      expect(stats.failed).toBe(2)
    })
  })

  describe('幂等性', () => {
    it('应该支持在 data 中指定 id 来实现幂等性', async () => {
      let processCount = 0
      const queue = createQueue<{ id?: string; value: number }>(async (dataList) => {
        processCount += dataList.length
        return catchIt(() => {})
      }, { batchSize: 10 })

      await queue.connect()
      await queue.enqueue({ id: 'unique-1', value: 1 })
      await queue.enqueue({ id: 'unique-1', value: 2 })
      await queue.enqueue({ id: 'unique-2', value: 3 })
      await new Promise(resolve => setTimeout(resolve, 1500))

      expect(processCount).toBe(2) // 只处理 unique-1 和 unique-2
    })
  })

  describe('延迟处理', () => {
    it('应该支持延迟批量处理', async () => {
      const startTime = Date.now()
      let processTime = 0

      const queue = createQueue<{ value: number }>(async (dataList) => {
        processTime = Date.now() - startTime
        return catchIt(() => {})
      }, { batchSize: 3, processingDelay: 2000 })

      await queue.connect()
      await queue.enqueue([{ value: 1 }, { value: 2 }, { value: 3 }])

      await new Promise(resolve => setTimeout(resolve, 1000))
      expect(processTime).toBe(0)

      await new Promise(resolve => setTimeout(resolve, 2500))
      expect(processTime).toBeGreaterThanOrEqual(1900)
    })
  })

  describe('队列操作', () => {
    it('应该正确返回队列统计信息', async () => {
      const queue = createQueue<{ value: number }>(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return catchIt(() => {})
      })

      await queue.connect()
      await queue.enqueue(Array.from({ length: 10 }, (_, i) => ({ value: i })))

      await new Promise(resolve => setTimeout(resolve, 50))
      const stats1 = await queue.statistics()
      expect(stats1.pending).toBeGreaterThan(0)

      await new Promise(resolve => setTimeout(resolve, 3000))
      const stats2 = await queue.statistics()
      expect(stats2.completed).toBe(10)
    })

    it('应该能够清空队列', async () => {
      const queue = createQueue<{ value: number }>(async () => catchIt(() => {}))
      await queue.connect()

      await queue.enqueue([{ value: 1 }, { value: 2 }])
      await queue.clear()

      const stats = await queue.statistics()
      expect(stats.pending).toBe(0)
    })
  })

  describe('并发安全性', () => {
    it('多个批量队列实例应该能安全地处理任务', async () => {
      const queueKey = `test-batch-concurrent-${Date.now()}`
      let totalProcessed = 0

      const handler = async (dataList: { value: number }[]) => {
        totalProcessed += dataList.length
        await new Promise(resolve => setTimeout(resolve, 100))
        return catchIt(() => {}) as Promise<import('@taicode/common-base').CatchResult<void, string>>
      }

      const queue1 = new BatchRedisQueue<{ value: number }>({
        redisUrl: REDIS_URL,
        queueKey,
        batchSize: 5,
        handler,
      })
      
      const queue2 = new BatchRedisQueue<{ value: number }>({
        redisUrl: REDIS_URL,
        queueKey,
        batchSize: 5,
        handler,
      })

      queues.push(queue1, queue2)

      await queue1.connect()
      await queue2.connect()

      await queue1.enqueue(Array.from({ length: 20 }, (_, i) => ({ value: i })))
      await new Promise(resolve => setTimeout(resolve, 3000))

      expect(totalProcessed).toBe(20)
    })
  })

  describe('批量数据边界测试', () => {
    it('应该能够处理包含大量数据的批次', async () => {
      let receivedBatch = false
      const queue = createQueue<{ content: string }>(async (dataList) => {
        expect(dataList.length).toBe(10)
        dataList.forEach(data => {
          expect(data.content.length).toBe(1000)
        })
        receivedBatch = true
        return catchIt(() => {})
      }, { batchSize: 10 })

      await queue.connect()
      await queue.enqueue(Array.from({ length: 10 }, () => ({
        content: 'x'.repeat(1000)
      })))
      await new Promise(resolve => setTimeout(resolve, 2000))

      expect(receivedBatch).toBe(true)
    })
  })

  describe('批量错误处理边界测试', () => {
    it('批量处理失败应该重试所有任务', async () => {
      let attemptCount = 0
      const queue = createQueue<{ value: number }>(async () => {
        attemptCount++
        if (attemptCount < 2) {
          throw new Error('Batch processing failed')
        }
        return catchIt(() => {})
      }, { batchSize: 3, maxRetries: 2 })

      await queue.connect()
      await queue.enqueue([{ value: 1 }, { value: 2 }, { value: 3 }])
      await new Promise(resolve => setTimeout(resolve, 3000))

      expect(attemptCount).toBe(2)
      const stats = await queue.statistics()
      expect(stats.completed).toBe(3)
    })

    it('批量处理超过最大重试次数应该标记为失败', async () => {
      let attemptCount = 0
      const queue = createQueue<{ value: number }>(async () => {
        attemptCount++
        throw new Error('Always fails')
      }, { batchSize: 3, maxRetries: 1 })

      await queue.connect()
      await queue.enqueue([{ value: 1 }, { value: 2 }, { value: 3 }])
      await new Promise(resolve => setTimeout(resolve, 3000))

      expect(attemptCount).toBe(2) // 初始 + 1 次重试
      const stats = await queue.statistics()
      expect(stats.failed).toBe(3)
    })
  })

  describe('批量延迟处理边界测试', () => {
    it('延迟时间为 0 的批量任务应该立即处理', async () => {
      const startTime = Date.now()
      let processTime = 0

      const queue = createQueue<{ value: number }>(async () => {
        processTime = Date.now() - startTime
        return catchIt(() => {})
      }, { batchSize: 5, processingDelay: 0 })

      await queue.connect()
      await queue.enqueue(Array.from({ length: 5 }, (_, i) => ({ value: i })))
      await new Promise(resolve => setTimeout(resolve, 2000))

      expect(processTime).toBeGreaterThan(0)
      expect(processTime).toBeLessThan(2000)
    })
  })
})
