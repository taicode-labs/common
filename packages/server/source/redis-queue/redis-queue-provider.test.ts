import { describe, it, expect, afterEach } from 'vitest'
import { RedisQueueProvider } from './redis-queue-provider.js'
import { clearQueue, getQueueTasks } from './test-helpers.js'
import type { RedisQueueProviderConfig, RedisQueueRegistry } from './types.js'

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
  foo?: string
  number?: number
  data?: unknown // 用于大数据测试或通用数据
}

// 为测试注册队列类型
declare module './types.js' {
  interface RedisQueueRegistry {
    [key: `test:provider:${string}`]: TestTaskData
  }
}

// 集成测试：只在显式提供 REDIS_URL 时运行（CI 默认不启用，避免依赖本机 Redis）
const REDIS_URL = process.env.REDIS_URL ?? ''

describe.skipIf(REDIS_URL === '')('RedisQueueProvider', () => {
  type QueueKey = keyof RedisQueueRegistry
  const providers: RedisQueueProvider<RedisQueueRegistry, QueueKey>[] = []

  afterEach(async () => {
    for (const provider of providers) {
      await clearQueue(provider)
      provider.disconnect()
    }
    providers.length = 0
  })

  const createProvider = (
    options?: Partial<
      Omit<RedisQueueProviderConfig, 'redisUrl' | 'queueKey'>
    >
  ) => {
    const uniqueKey =
      `test:provider:${Date.now()}:${Math.random()}` as keyof RedisQueueRegistry
    const provider = new RedisQueueProvider(uniqueKey, {
      redisUrl: REDIS_URL,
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
      const provider = createProvider()
      await provider.connect()

      const taskId = await provider.enqueue({ foo: 'bar' })
      expect(taskId).toBeTruthy()

      const stats = await provider.statistics()
      expect(stats.pending).toBe(1)
    })

    it('应该能够批量入队任务', async () => {
      const provider = createProvider()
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
      const provider = createProvider()
      await provider.connect()

      const taskId = await provider.enqueue({ test: 'data', number: 42 })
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
      const provider = createProvider()
      await provider.connect()

      await provider.enqueue([{ test: '1' }, { test: '2' }, { test: '3' }])

      const stats = await provider.statistics()
      expect(stats.pending).toBe(3)
      expect(stats.processing).toBe(0)
      expect(stats.completed).toBe(0)
      expect(stats.failed).toBe(0)
    })

    it('应该能够清空队列', async () => {
      const provider = createProvider()
      await provider.connect()

      await provider.enqueue([{ data: 1 }, { data: 2 }])
      await provider.clear()

      const stats = await provider.statistics()
      expect(stats.pending).toBe(0)
    })

    it('应该能够使用 getQueueTasks 获取特定状态的任务', async () => {
      const provider = createProvider()
      await provider.connect()

      await provider.enqueue([
        { name: 'task1' },
        { name: 'task2' },
        { name: 'task3' },
      ])

      const pendingTasks = await getQueueTasks(provider, 'pending')
      expect(pendingTasks).toHaveLength(3)
      expect(pendingTasks.every(t => t.status === 'pending')).toBe(true)

      // 验证任务数据
      const taskNames = pendingTasks.map(t => t.data.name)
      expect(taskNames).toContain('task1')
      expect(taskNames).toContain('task2')
      expect(taskNames).toContain('task3')
    })
  })

  describe('幂等性', () => {
    it('应该支持在 data 中指定 id 来实现幂等性', async () => {
      const provider = createProvider()
      await provider.connect()

      await provider.enqueue({ id: 'unique-1', value: 1 })
      await provider.enqueue({ id: 'unique-1', value: 2 })
      await provider.enqueue({ id: 'unique-2', value: 3 })

      const stats = await provider.statistics()
      expect(stats.pending).toBe(2) // 只有 unique-1 和 unique-2
    })

    it('应该拒绝非 string 类型的 id 并抛出 TypeError', async () => {
      const provider = createProvider()
      await provider.connect()

      // 尝试传入数字类型的 id,应该抛出 TypeError
      await expect(async () => {
        await provider.enqueue({ id: 123 as unknown as string, value: 'test' })
      }).rejects.toThrow(TypeError)

      await expect(async () => {
        await provider.enqueue({ id: 123 as unknown as string, value: 'test' })
      }).rejects.toThrow(/must be a string/)

      // 尝试传入布尔类型的 id,应该抛出 TypeError
      await expect(async () => {
        await provider.enqueue({ id: true as unknown as string, value: 'test' })
      }).rejects.toThrow(TypeError)

      // 尝试传入对象类型的 id,应该抛出 TypeError
      await expect(async () => {
        await provider.enqueue({
          id: { nested: 'value' } as unknown as string,
          value: 'test',
        })
      }).rejects.toThrow(TypeError)

      // 字符串类型的 id 应该正常工作
      await expect(
        provider.enqueue({ id: '123', value: 'test' })
      ).resolves.not.toThrow()

      // 验证只有字符串 ID 的任务被入队
      const stats = await provider.statistics()
      expect(stats.pending).toBe(1)
    })
  })

  describe('延迟处理', () => {
    it('应该支持延迟入队任务', async () => {
      const provider = createProvider({ processingDelay: 2000 })
      await provider.connect()

      const taskId = (await provider.enqueue({ test: true })) as string
      const task = await provider.getTask(taskId)

      expect(task?.delayUntil).toBeDefined()
      expect(task?.delayUntil).toBeGreaterThan(Date.now())
    })
  })
})
