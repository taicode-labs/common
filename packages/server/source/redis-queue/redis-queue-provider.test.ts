import { describe, it, expect, afterEach } from 'vitest'
import { RedisQueueProvider } from './redis-queue-provider'

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

describe('RedisQueueProvider', () => {
  const providers: RedisQueueProvider<any>[] = []

  afterEach(async () => {
    for (const provider of providers) {
      try {
        await provider.clear()
      } catch (error) {
        // 忽略清理错误
      }
      provider.disconnect()
    }
    providers.length = 0
  })

  const createProvider = <T extends import('./types').TaskData = import('./types').TaskData>(
    options?: Partial<Omit<import('./types').RedisQueueProviderConfig<string, T>, 'redisUrl' | 'queueKey'>>
  ) => {
    const uniqueKey = `test:provider:${Date.now()}:${Math.random()}`
    const provider = new RedisQueueProvider<T>({
      redisUrl: REDIS_URL,
      queueKey: uniqueKey,
      ...options,
    })
    providers.push(provider)
    return provider
  }

  describe('连接管理', () => {
    it('应该成功连接到 Redis', async () => {
      const provider = createProvider()
      await provider.connect()
      const health = await provider.health()
      expect(health).toBe(true)
    })
  })

  describe('任务入队', () => {
    it('应该成功将任务推入队列', async () => {
      const provider = createProvider<{ foo: string }>()
      await provider.connect()
      
      const taskId = await provider.enqueue({ foo: 'bar' })
      expect(taskId).toBeTruthy()

      const stats = await provider.statistics()
      expect(stats.pending).toBe(1)
    })

    it('应该能够批量入队任务', async () => {
      const provider = createProvider<{ value: number }>()
      await provider.connect()
      
      const taskIds = await provider.enqueue([
        { value: 1 },
        { value: 2 },
        { value: 3 },
      ])

      expect(taskIds).toHaveLength(3)

      const stats = await provider.statistics()
      expect(stats.pending).toBe(3)
    })

    it('入队的任务应该包含正确的元数据', async () => {
      const provider = createProvider<{ test: string; number: number }>()
      await provider.connect()
      
      const taskId = await provider.enqueue({ test: 'data', number: 42 }) as string
      const task = await provider.getTask(taskId)

      expect(task).toBeTruthy()
      expect(task?.id).toBe(taskId)
      expect(task?.data).toEqual({ test: 'data', number: 42 })
      expect(task?.status).toBe('pending')
      expect(task?.retryCount).toBe(0)
    })
  })

  describe('队列操作', () => {
    it('应该正确返回队列统计信息', async () => {
      const provider = createProvider<{ test: string }>()
      await provider.connect()

      await provider.enqueue([
        { test: '1' },
        { test: '2' },
        { test: '3' },
      ])

      const stats = await provider.statistics()
      expect(stats.pending).toBe(3)
      expect(stats.processing).toBe(0)
      expect(stats.completed).toBe(0)
      expect(stats.failed).toBe(0)
    })

    it('应该能够清空队列', async () => {
      const provider = createProvider<{ data: number }>()
      await provider.connect()

      await provider.enqueue([{ data: 1 }, { data: 2 }])
      await provider.clear()

      const stats = await provider.statistics()
      expect(stats.pending).toBe(0)
    })
  })

  describe('幂等性', () => {
    it('应该支持在 data 中指定 id 来实现幂等性', async () => {
      const provider = createProvider<{ id?: string; value: number }>()
      await provider.connect()

      await provider.enqueue({ id: 'unique-1', value: 1 })
      await provider.enqueue({ id: 'unique-1', value: 2 })
      await provider.enqueue({ id: 'unique-2', value: 3 })

      const stats = await provider.statistics()
      expect(stats.pending).toBe(2) // 只有 unique-1 和 unique-2
    })
  })

  describe('延迟处理', () => {
    it('应该支持延迟入队任务', async () => {
      const provider = createProvider<{ test: boolean }>({ processingDelay: 2000 })
      await provider.connect()

      const taskId = await provider.enqueue({ test: true }) as string
      const task = await provider.getTask(taskId)

      expect(task?.delayUntil).toBeDefined()
      expect(task?.delayUntil).toBeGreaterThan(Date.now())
    })
  })
})
