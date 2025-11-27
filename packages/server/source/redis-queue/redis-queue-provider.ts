import { randomUUID } from 'node:crypto'

import { RedisQueueCommon } from './redis-queue-common'
import type { RedisQueueProviderConfig, TaskData, Task, QueueStats } from './types'
import type { InferTaskData } from './registry'

/**
 * Redis 队列生产者
 * 
 * 只负责任务的入队和队列管理,不包含消费逻辑
 * 
 * @template T 任务数据类型
 * 
 * @example
 * ```ts
 * // 使用类型注册表
 * const provider = new RedisQueueProvider<'email-queue'>({
 *   redisUrl: 'redis://localhost:6379',
 *   queueKey: 'email-queue',
 * })
 * 
 * // 或直接指定类型
 * const provider = new RedisQueueProvider<EmailTask>({
 *   redisUrl: 'redis://localhost:6379',
 *   queueKey: 'email-queue',
 * })
 * ```
 */
export class RedisQueueProvider<T extends TaskData = TaskData> extends RedisQueueCommon<T> {
  private readonly processingDelay: number

  constructor(config: RedisQueueProviderConfig<string, T>) {
    super({
      redisUrl: config.redisUrl,
      redisClient: config.redisClient,
      queueKey: config.queueKey,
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
  async enqueue(data: T[]): Promise<string[]>
  async enqueue(data: T): Promise<string>
  async enqueue(data: T | T[]): Promise<string | string[]> {
    if (!this.redis) {
      console.warn('[RedisQueueProvider] Redis not available, skipping task enqueue')
      return Array.isArray(data) ? [] : ''
    }

    // 统一处理为数组
    const dataList = Array.isArray(data) ? data : [data]
    const taskIds: string[] = []

    // 使用 Lua 脚本确保幂等入队的原子性
    const enqueueScript = `
      local taskKey = KEYS[1]
      local pendingQueue = KEYS[2]
      local taskData = ARGV[1]
      local ttl = tonumber(ARGV[2])
      local taskId = ARGV[3]
      
      -- 检查任务是否已存在
      local exists = redis.call('EXISTS', taskKey)
      if exists == 1 then
        return 0  -- 任务已存在,跳过
      end
      
      -- 原子化操作: 创建任务 + 推入队列
      redis.call('SETEX', taskKey, ttl, taskData)
      redis.call('RPUSH', pendingQueue, taskId)
      return 1  -- 成功创建
    `

    for (const item of dataList) {
      // 检查 data 中是否包含自定义 id
      const customId = item.id
      const taskId = customId || randomUUID()
      const taskKey = `${this.queueKey}:task:${taskId}`

      const task: Task<T> = {
        id: taskId,
        data: item,
        retryCount: 0,
        maxRetries: 3, // 默认值,实际由 Consumer 控制
        createdTime: new Date().toISOString(),
        status: 'pending',
        ...(this.processingDelay > 0 && { delayUntil: Date.now() + this.processingDelay }),
      }

      // 使用 Lua 脚本原子化入队
      const result = await this.redis.eval(enqueueScript, {
        keys: [taskKey, this.pendingQueue],
        arguments: [JSON.stringify(task), this.cleanupDelay.toString(), taskId],
      })

      if (result === 0) {
        console.log(`[RedisQueueProvider] Task already exists, skipping: ${taskId}`)
      } else {
        console.log(`[RedisQueueProvider] Enqueued task: ${task.id}`)
      }
      
      taskIds.push(taskId)
    }

    // 返回单个 ID 或 ID 数组
    return Array.isArray(data) ? taskIds : taskIds[0]
  }

  /**
   * 获取任务详情
   */
  async getTask(taskId: string): Promise<Task<T> | null> {
    if (!this.redis) return null

    const taskKey = `${this.queueKey}:task:${taskId}`
    const taskData = await this.redis.get(taskKey)

    if (!taskData) return null

    return JSON.parse(taskData) as Task<T>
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
   */
  async clear(): Promise<void> {
    if (!this.redis) return

    // 获取所有队列中的任务 ID
    const [pendingIds, processingIds, completedIds, failedIds] = await Promise.all([
      this.redis.lRange(this.pendingQueue, 0, -1),
      this.redis.lRange(this.processingQueue, 0, -1),
      this.redis.lRange(this.completedQueue, 0, -1),
      this.redis.lRange(this.failedQueue, 0, -1),
    ])

    const allTaskIds = [...pendingIds, ...processingIds, ...completedIds, ...failedIds]

    // 删除所有任务数据
    const taskKeys = allTaskIds.map(id => `${this.queueKey}:task:${id}`)
    if (taskKeys.length > 0) {
      await this.redis.del(taskKeys)
    }

    // 删除所有队列
    await this.redis.del([
      this.pendingQueue,
      this.processingQueue,
      this.completedQueue,
      this.failedQueue,
    ])
  }

}
