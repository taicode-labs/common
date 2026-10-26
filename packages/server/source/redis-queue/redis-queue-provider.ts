import { randomUUID } from 'node:crypto'

import { logger } from '@taicode/common-base'
import { RedisQueueCommon } from './redis-queue-common.js'
import type { AnyRegistry, RedisQueueRegistry, RedisQueueProviderConfig, Task, QueueStats } from './types.js'

/**
 * Redis 队列生产者
 * 
 * 只负责任务的入队和队列管理,不包含消费逻辑
 * 
 * @template R Registry 类型,默认为 RedisQueueRegistry
 * @template K 队列键类型
 * 
 * @example
 * ```ts
 * // 方式 1: 使用默认 RedisQueueRegistry (需要提前声明模块扩展)
 * const provider = new RedisQueueProvider('email-queue', {
 *   redisUrl: 'redis://localhost:6379'
 * })
 * 
 * await provider.enqueue({
 *   to: 'user@example.com', // 类型自动推断
 *   subject: 'Hello',
 *   body: 'World'
 * })
 * 
 * // 方式 2: 使用自定义 Registry
 * interface MyRegistry {
 *   'order-queue': { orderId: string; amount: number }
 * }
 * 
 * const provider = new RedisQueueProvider<MyRegistry, 'order-queue'>(
 *   'order-queue',
 *   { redisUrl: 'redis://localhost:6379' }
 * )
 * 
 * await provider.enqueue({ orderId: '123', amount: 100 })
 * ```
 */
export class RedisQueueProvider<
  R extends AnyRegistry = RedisQueueRegistry,
  K extends keyof R & string = keyof R & string
> extends RedisQueueCommon {
  private readonly processingDelay: number

  constructor(queueKey: K, config: RedisQueueProviderConfig = {}) {
    super(queueKey, {
      redisUrl: config.redisUrl,
      redisClient: config.redisClient,
      cleanupDelay: config.cleanupDelay,
    })

    this.processingDelay = config.processingDelay ?? 0 // 默认立即执行
  }

  protected getLogPrefix(): string {
    return 'RedisQueueProvider'
  }



  /**
   * 将任务推入队列(支持单个或批量)
   * @param data 任务数据(单个或数组)。可以在 data 中包含 `id` 字段来实现幂等性
   * 
   * @example
   * // 普通任务,自动生成 ID
   * await provider.enqueue({ to: 'user@example.com' })
   * 
   * // 幂等任务,手动指定 ID,重复提交会被忽略
   * await provider.enqueue({ id: 'email-123', to: 'user@example.com' })
   * await provider.enqueue({ id: 'email-123', to: 'user@example.com' }) // 会被跳过
   */
  async enqueue(data: R[K][]): Promise<string[]>
  async enqueue(data: R[K]): Promise<string>
  async enqueue(data: R[K] | R[K][]): Promise<string | string[]> {
    if (!this.redis) {
      logger.warn('[RedisQueueProvider] Redis not available, skipping task enqueue')
      return Array.isArray(data) ? [] : ''
    }

    // 统一处理为数组
    const dataList = Array.isArray(data) ? data : [data]
    const taskIds: string[] = []
    const tasks: Task<R[K]>[] = []

    // 准备任务数据
    for (const item of dataList) {
      const customId = (item as { id?: string }).id
      
      // 严格检查 id 类型,只接受 string
      if (customId !== undefined && typeof customId !== 'string') {
        throw new TypeError(
          `[RedisQueueProvider] Task id must be a string, got ${typeof customId}. ` +
          'Please use string type for task id field.'
        )
      }
      
      const taskId = customId || randomUUID()

      const task: Task<R[K]> = {
        id: taskId,
        data: item,
        retryCount: 0,
        maxRetries: 3, // 默认值,实际由 Consumer 控制
        createdTime: new Date().toISOString(),
        status: 'pending',
        ...(this.processingDelay > 0 && { delayUntil: Date.now() + this.processingDelay }),
      }

      taskIds.push(taskId)
      tasks.push(task)
    }

    // 使用 Lua 脚本批量原子化入队
    const batchEnqueueScript = `
      local pendingQueue = KEYS[1]
      local ttl = tonumber(ARGV[1])
      local queueKeyPrefix = ARGV[2]
      local successCount = 0
      
      -- ARGV[3], ARGV[5], ARGV[7]... 是 taskId
      -- ARGV[4], ARGV[6], ARGV[8]... 是 taskData
      for i = 3, #ARGV, 2 do
        local taskId = ARGV[i]
        local taskData = ARGV[i + 1]
        local taskKey = queueKeyPrefix .. ':task:' .. taskId
        
        -- 检查任务是否已存在
        local exists = redis.call('EXISTS', taskKey)
        if exists == 0 then
          -- 原子化操作: 创建任务 + 推入队列
          redis.call('SETEX', taskKey, ttl, taskData)
          redis.call('RPUSH', pendingQueue, taskId)
          successCount = successCount + 1
        end
      end
      
      return successCount
    `

    // 构建参数数组 - Redis 要求所有参数都是字符串
    const args: string[] = [this.cleanupDelay.toString(), this.queueKey]
    for (let i = 0; i < tasks.length; i++) {
      args.push(taskIds[i])
      args.push(JSON.stringify(tasks[i]))
    }

    const successCount = await this.redis.eval(batchEnqueueScript, {
      keys: [this.pendingQueue],
      arguments: args,
    }) as number

    if (successCount < tasks.length) {
      logger.info(`[RedisQueueProvider] ${tasks.length - successCount} tasks already exist, skipped`)
    }
    if (successCount > 0) {
      logger.info(`[RedisQueueProvider] Enqueued ${successCount} tasks`)
    }

    // 返回单个 ID 或 ID 数组
    return Array.isArray(data) ? taskIds : taskIds[0]
  }

  /**
   * 获取任务详情
   */
  async getTask(taskId: string): Promise<Task<R[K]> | null> {
    if (!this.redis) return null

    const taskKey = `${this.queueKey}:task:${taskId}`
    const taskData = await this.redis.get(taskKey)

    if (!taskData) return null

    return JSON.parse(taskData) as Task<R[K]>
  }

  /**
   * 获取队列统计信息（O(1) 时间复杂度）
   */
  async statistics(): Promise<QueueStats> {
    if (!this.redis) {
      return { pending: 0, processing: 0, completed: 0, failed: 0 }
    }

    const [pending, processing, completed, failed] = await Promise.all([
      this.redis.lLen(this.pendingQueue),
      this.redis.lLen(this.processingQueue),
      this.redis.lLen(this.completedQueue),
      this.redis.lLen(this.failedQueue),
    ])

    return { pending, processing, completed, failed }
  }

  /**
   * 清空所有队列和任务数据
   * 使用 Lua 脚本确保原子性
   */
  async clear(): Promise<void> {
    if (!this.redis) return

    // 使用 Lua 脚本原子化清空队列和任务
    const clearScript = `
      local queueKeyPrefix = ARGV[1]
      local pendingQueue = KEYS[1]
      local processingQueue = KEYS[2]
      local completedQueue = KEYS[3]
      local failedQueue = KEYS[4]
      
      -- 获取所有队列中的任务 ID
      local allTaskIds = {}
      local pendingIds = redis.call('LRANGE', pendingQueue, 0, -1)
      local processingIds = redis.call('LRANGE', processingQueue, 0, -1)
      local completedIds = redis.call('LRANGE', completedQueue, 0, -1)
      local failedIds = redis.call('LRANGE', failedQueue, 0, -1)
      
      -- 合并所有任务 ID
      for _, id in ipairs(pendingIds) do table.insert(allTaskIds, id) end
      for _, id in ipairs(processingIds) do table.insert(allTaskIds, id) end
      for _, id in ipairs(completedIds) do table.insert(allTaskIds, id) end
      for _, id in ipairs(failedIds) do table.insert(allTaskIds, id) end
      
      -- 删除所有任务数据
      for _, taskId in ipairs(allTaskIds) do
        local taskKey = queueKeyPrefix .. ':task:' .. taskId
        redis.call('DEL', taskKey)
      end
      
      -- 删除所有队列
      redis.call('DEL', pendingQueue, processingQueue, completedQueue, failedQueue)
      
      return #allTaskIds
    `

    const deletedCount = await this.redis.eval(clearScript, {
      keys: [
        this.pendingQueue,
        this.processingQueue,
        this.completedQueue,
        this.failedQueue,
      ],
      arguments: [this.queueKey],
    }) as number

    if (deletedCount > 0) {
      logger.info(`[RedisQueueProvider] Cleared ${deletedCount} tasks`)
    }
  }

}
