import { randomUUID } from 'node:crypto'
import { createClient, RedisClientType } from 'redis'
import { catchIt, CatchResult } from '@taicode/common-base'
import type { Status, TaskData, Task, TaskHandler, QueueStats } from './types'

/**
 * 任务队列配置
 */
export interface TaskQueueConfig {
  redisUrl: string // Redis 连接 URL，必填
  queueKey: string // 队列键名，必填且至少 6 个字符
  maxTTL?: number // 任务在 Redis 中的存活时间（秒），默认 24 小时
  maxRetries?: number // 最大重试次数，默认 3 次
  concurrency?: number // 并发处理任务数，默认 1
  consumerInterval?: number // 消费者轮询间隔（毫秒），默认 1000ms
  delay?: number // 任务入队后延迟处理时间（毫秒），默认 0（立即处理）。设置延迟可增强幂等性去重效果
  processingTimeout?: number // 任务处理超时时间（毫秒），超过此时间的任务将被重试或标记为失败，默认 60000ms (60秒)
}

/**
 * 通用任务队列类
 * 
 * 提供基于 Redis 的任务队列功能，支持：
 * - 任务入队和持久化
 * - 自动重试机制
 * - 任务状态追踪
 * - 分布式消费
 * 
 * @example
 * ```ts
 * const queue = new RedisQueue({
 *   redisUrl: 'redis://localhost:6379',
 *   queueKey: 'my-queue',
 *   concurrency: 5, // 并发处理 5 个任务
 * })
 * 
 * // 注册任务处理器
 * queue.handle('send-email', async (data) => {
 *   await sendEmail(data.to, data.subject)
 * })
 * 
 * // 连接 Redis（自动启动消费者）
 * await queue.connect()
 * 
 * // 入队任务（自动开始处理）
 * await queue.enqueue('send-email', { to: 'user@example.com', subject: 'Hello' })
 * 
 * // 获取队列统计信息（O(1) 时间复杂度）
 * const stats = await queue.statistics()
 * console.log(stats) // { pending: 5, processing: 2, completed: 2, failed: 1 }
 * ```
 */
export class RedisQueue {
  private consumerRunning = false
  private redis: RedisClientType | null = null
  private consumerInterval: NodeJS.Timeout | null = null
  private recoveryInterval: NodeJS.Timeout | null = null
  private processingTasks = 0 // 当前正在处理的任务数

  private readonly config: Required<TaskQueueConfig>
  private readonly handlers = new Map<string, TaskHandler>()

  // 不同状态队列的键名
  private readonly failedQueue: string
  private readonly pendingQueue: string
  private readonly processingQueue: string
  private readonly completedQueue: string

  constructor(config: TaskQueueConfig) {
    // 验证必填参数
    if (!config.redisUrl) {
      throw new Error('[TaskQueue] redisUrl is required')
    }
    if (!config.queueKey) {
      throw new Error('[TaskQueue] queueKey is required')
    }
    if (config.queueKey.length < 6) {
      throw new Error('[TaskQueue] queueKey must be at least 6 characters long')
    }

    this.config = {
      queueKey: config.queueKey,
      redisUrl: config.redisUrl,
      maxTTL: config.maxTTL || 86400, // 24 hours
      maxRetries: config.maxRetries || 3,
      concurrency: config.concurrency || 1,
      consumerInterval: config.consumerInterval || 1000,
      delay: config.delay || 0, // 默认不延迟
      processingTimeout: config.processingTimeout || 60000, // 60 seconds
    }

    // 初始化不同状态队列的键名
    this.failedQueue = `${config.queueKey}:failed`
    this.pendingQueue = `${config.queueKey}:pending`
    this.completedQueue = `${config.queueKey}:completed`
    this.processingQueue = `${config.queueKey}:processing`

    this.redis = createClient({ url: this.config.redisUrl })

    // 添加错误处理
    this.redis.on('error', (err) => {
      console.error('[TaskQueue] Redis Client Error:', err)
    })
  }

  /**
   * 连接 Redis 并自动启动消费者
   */
  async connect(): Promise<void> {
    if (this.redis && !this.redis.isOpen) {
      await this.redis.connect().catch((error) => {
        console.error('[TaskQueue] Failed to connect to Redis:', error)
        throw error
      })
      // 连接成功后启动消费者和恢复机制
      this.startConsumer()
      this.startRecovery()
    }
  }

  /**
   * 断开 Redis 连接并停止消费者
   */
  disconnect(): void {
    this.stopConsumer()
    this.stopRecovery()
    if (this.redis && this.redis.isOpen) {
      this.redis.disconnect().catch((error) => {
        console.error('[TaskQueue] Failed to disconnect:', error)
      })
    }
  }

  /**
   * 注册任务处理器
   */
  handle<T extends TaskData = TaskData>(type: string, handler: TaskHandler<T>): void {
    this.handlers.set(type, handler as TaskHandler)
  }

  /**
   * 将任务推入队列(支持单个或批量)
   * @param type 任务类型
   * @param data 任务数据(单个或数组)。可以在 data 中包含 `id` 字段来实现幂等性
   * 
   * @example
   * // 普通任务,自动生成 ID
   * await queue.enqueue('send-email', { to: 'user@example.com' })
   * 
   * // 幂等任务,手动指定 ID,重复提交会被忽略
   * await queue.enqueue('send-email', { id: 'email-123', to: 'user@example.com' })
   * await queue.enqueue('send-email', { id: 'email-123', to: 'user@example.com' }) // 会被跳过
   */
  async enqueue<T extends TaskData = TaskData>(type: string, data: T[]): Promise<string[]>
  async enqueue<T extends TaskData = TaskData>(type: string, data: T): Promise<string>
  async enqueue<T extends TaskData = TaskData>(type: string, data: T | T[]): Promise<string | string[]> {
    if (!this.redis) {
      console.warn('[TaskQueue] Redis not available, skipping task enqueue')
      return Array.isArray(data) ? [] : ''
    }

    // 统一处理为数组
    const dataList = Array.isArray(data) ? data : [data]
    const taskIds: string[] = []

    for (const item of dataList) {
      // 检查 data 中是否包含自定义 id
      const customId = item.id
      const taskId = customId ? `${type}:${customId}` : `${type}:${randomUUID()}`
      const taskKey = `${this.config.queueKey}:task:${taskId}`

      // 如果指定了自定义 ID,检查任务是否已存在
      if (customId) {
        const existingTask = await this.redis.get(taskKey)
        if (existingTask) {
          console.log(`[TaskQueue] Task already exists, skipping: ${taskId}`)
          taskIds.push(taskId)
          continue
        }
      }

      const task: Task<T> = {
        id: taskId,
        type,
        data: item,
        retryCount: 0,
        maxRetries: this.config.maxRetries,
        createdTime: new Date().toISOString(),
        status: 'pending',
        ...(this.config.delay > 0 && { delayUntil: Date.now() + this.config.delay }),
      }

      // 保存任务详情
      await this.redis.setEx(taskKey, this.config.maxTTL, JSON.stringify(task))

      // 推入 pending 队列
      await this.redis.rPush(this.pendingQueue, task.id)

      console.log(`[TaskQueue] Enqueued task: ${task.type} (${task.id})`)
      taskIds.push(task.id)
    }

    // 返回单个 ID 或 ID 数组
    return Array.isArray(data) ? taskIds : taskIds[0]
  }

  /**
   * 获取任务详情
   */
  async getTask(taskId: string): Promise<Task | null> {
    if (!this.redis) return null

    const taskKey = `${this.config.queueKey}:task:${taskId}`
    const taskData = await this.redis.get(taskKey)

    if (!taskData) return null

    return JSON.parse(taskData) as Task
  }

  /**
   * 更新任务状态并移动到对应队列（原子操作）
   */
  private async applyStatus(taskId: string, oldStatus: Status, newStatus: Status): Promise<void> {
    if (!this.redis) return

    const task = await this.getTask(taskId)
    if (!task) return

    task.status = newStatus

    const taskKey = `${this.config.queueKey}:task:${taskId}`
    const oldQueue = this.getQueueByStatus(oldStatus)
    const newQueue = this.getQueueByStatus(newStatus)

    if (oldQueue !== newQueue) {
      // 使用 Lua 脚本确保原子性：更新任务 + 移动队列
      const script = `
        redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
        redis.call('LREM', KEYS[2], 0, ARGV[3])
        redis.call('RPUSH', KEYS[3], ARGV[3])
        return 1
      `
      await this.redis.eval(script, {
        keys: [taskKey, oldQueue, newQueue],
        arguments: [this.config.maxTTL.toString(), JSON.stringify(task), taskId],
      })
    } else {
      // 只更新任务数据
      await this.redis.setEx(taskKey, this.config.maxTTL, JSON.stringify(task))
    }
  }

  /**
   * 根据状态获取对应的队列键
   */
  private getQueueByStatus(status: Status): string {
    switch (status) {
      case 'pending': return this.pendingQueue
      case 'processing': return this.processingQueue
      case 'completed': return this.completedQueue
      case 'failed': return this.failedQueue
      default: return this.pendingQueue
    }
  }

  /**
   * 恢复超时的任务
   * 检查 processing 队列中的任务，将超时的任务重试或标记为失败
   */
  private async recoverStalledTasks(): Promise<void> {
    if (!this.redis) return

    try {
      const processingTaskIds = await this.redis.lRange(this.processingQueue, 0, -1)
      if (processingTaskIds.length === 0) {
        return
      }

      const now = Date.now()
      let recoveredCount = 0

      for (const taskId of processingTaskIds) {
        const task = await this.getTask(taskId)
        if (!task) {
          // 任务不存在，从队列中移除
          await this.redis.lRem(this.processingQueue, 0, taskId)
          continue
        }

        // 检查是否超时
        const processingTime = now - (task.processingStartTime || now)
        if (processingTime > this.config.processingTimeout) {
          console.log(`[TaskQueue] Task timeout: ${taskId} (processing time: ${processingTime}ms)`)

          const taskKey = `${this.config.queueKey}:task:${taskId}`

          // 检查是否还可以重试
          if (task.retryCount < task.maxRetries) {
            // 重试：放回 pending 队列
            task.status = 'pending'
            task.retryCount++
            task.processingStartTime = undefined

            // 使用 Lua 脚本确保原子性
            const script = `
              redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
              redis.call('LREM', KEYS[2], 0, ARGV[3])
              redis.call('RPUSH', KEYS[3], ARGV[3])
              return 1
            `
            await this.redis.eval(script, {
              keys: [taskKey, this.processingQueue, this.pendingQueue],
              arguments: [this.config.maxTTL.toString(), JSON.stringify(task), taskId],
            })
            console.log(`[TaskQueue] Task ${taskId} will retry (${task.retryCount}/${task.maxRetries})`)
          } else {
            // 已达到最大重试次数，标记为失败
            task.status = 'failed'
            task.processingStartTime = undefined

            // 使用 Lua 脚本确保原子性
            const script = `
              redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
              redis.call('LREM', KEYS[2], 0, ARGV[3])
              redis.call('RPUSH', KEYS[3], ARGV[3])
              return 1
            `
            await this.redis.eval(script, {
              keys: [taskKey, this.processingQueue, this.failedQueue],
              arguments: [this.config.maxTTL.toString(), JSON.stringify(task), taskId],
            })
            console.error(`[TaskQueue] Task ${taskId} failed after timeout`)
          }

          recoveredCount++
        }
      }

      if (recoveredCount > 0) {
        console.log(`[TaskQueue] Recovered ${recoveredCount} timeout tasks`)
      }
    } catch (error) {
      console.error('[TaskQueue] Failed to recover stalled tasks:', error)
    }
  }

  /**
   * 处理单个任务
   */
  private async processTask(taskId: string): Promise<void> {
    this.processingTasks++
    try {
      const task = await this.getTask(taskId)
      if (!task) {
        console.warn(`[TaskQueue] Task not found: ${taskId}`)
        return
      }

      if (task.status !== 'pending') {
        console.log(`[TaskQueue] Task ${taskId} is not pending (status: ${task.status}), marking as failed`)
        await this.applyStatus(taskId, task.status, 'failed')
        return
      }

      // 检查是否达到延迟时间
      if (task.delayUntil && Date.now() < task.delayUntil) {
        // 还未到达延迟时间，放回队列
        await this.redis!.rPush(this.pendingQueue, taskId)
        console.log(`[TaskQueue] Task ${taskId} delayed until ${new Date(task.delayUntil).toISOString()}`)
        return
      }

      const handler = this.handlers.get(task.type)
      if (!handler) {
        console.error(`[TaskQueue] No handler registered for task type: ${task.type}`)
        await this.applyStatus(taskId, 'pending', 'failed')
        return
      }

      try {
        // 更新状态为处理中
        await this.applyStatus(taskId, 'pending', 'processing')
        
        // 设置开始处理时间
        task.processingStartTime = Date.now()
        const taskKey = `${this.config.queueKey}:task:${taskId}`
        await this.redis!.setEx(taskKey, this.config.maxTTL, JSON.stringify(task))

        // 执行任务处理器
        await handler(task.data)

        // 更新状态为完成
        await this.applyStatus(taskId, 'processing', 'completed')
        console.log(`[TaskQueue] Task completed: ${taskId}`)
      } catch (error) {
        console.error(`[TaskQueue] Task failed: ${taskId}`, error)

        // 检查是否需要重试
        if (task.retryCount < task.maxRetries) {
          task.retryCount++
          task.status = 'pending'
          task.processingStartTime = undefined

          const taskKey = `${this.config.queueKey}:task:${taskId}`
          // 使用 Lua 脚本确保原子性
          const script = `
            redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
            redis.call('LREM', KEYS[2], 0, ARGV[3])
            redis.call('RPUSH', KEYS[3], ARGV[3])
            return 1
          `
          await this.redis!.eval(script, {
            keys: [taskKey, this.processingQueue, this.pendingQueue],
            arguments: [this.config.maxTTL.toString(), JSON.stringify(task), taskId],
          })
          console.log(`[TaskQueue] Task ${taskId} will retry (${task.retryCount}/${task.maxRetries})`)
        } else {
          task.status = 'failed'
          task.processingStartTime = undefined

          const taskKey = `${this.config.queueKey}:task:${taskId}`
          // 使用 Lua 脚本确保原子性
          const script = `
            redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
            redis.call('LREM', KEYS[2], 0, ARGV[3])
            redis.call('RPUSH', KEYS[3], ARGV[3])
            return 1
          `
          await this.redis!.eval(script, {
            keys: [taskKey, this.processingQueue, this.failedQueue],
            arguments: [this.config.maxTTL.toString(), JSON.stringify(task), taskId],
          })
          console.error(`[TaskQueue] Task ${taskId} failed after ${task.maxRetries} retries`)
        }
      }
    } finally {
      this.processingTasks--
    }
  }

  /**
   * 启动恢复机制（内部方法，自动调用）
   */
  private startRecovery(): void {
    if (this.recoveryInterval || !this.redis) {
      return
    }

    // 立即执行一次恢复
    this.recoverStalledTasks().catch(error => {
      console.error('[TaskQueue] Initial recovery error:', error)
    })

    // 定期检查（每 10 秒检查一次）
    this.recoveryInterval = setInterval(() => {
      this.recoverStalledTasks().catch(error => {
        console.error('[TaskQueue] Recovery error:', error)
      })
    }, 10000)

    console.log('[TaskQueue] Recovery mechanism started')
  }

  /**
   * 停止恢复机制（内部方法，自动调用）
   */
  private stopRecovery(): void {
    if (this.recoveryInterval) {
      clearInterval(this.recoveryInterval)
      this.recoveryInterval = null
      console.log('[TaskQueue] Recovery mechanism stopped')
    }
  }

  /**
   * 启动消费者（内部方法，自动调用）
   */
  private startConsumer(): void {
    if (this.consumerRunning || !this.redis) {
      return
    }

    this.consumerRunning = true
    console.log(`[TaskQueue] Consumer started with concurrency: ${this.config.concurrency}`)

    this.consumerInterval = setInterval(async () => {
      try {
        // 检查当前是否有可用的并发槽位
        const availableSlots = this.config.concurrency - this.processingTasks
        if (availableSlots <= 0) {
          return // 已达到并发限制，等待下一次轮询
        }

        // 批量取出多个任务（最多取 availableSlots 个）
        const taskIds: string[] = []
        for (let i = 0; i < availableSlots; i++) {
          const taskId = await this.redis!.lPop(this.pendingQueue)
          if (taskId) {
            taskIds.push(taskId)
          } else {
            break // 队列为空
          }
        }

        // 并发处理所有任务（不等待完成）
        taskIds.forEach(taskId => {
          this.processTask(taskId).catch(error => {
            console.error(`[TaskQueue] Unhandled error in processTask: ${taskId}`, error)
          })
        })
      } catch (error) {
        console.error('[TaskQueue] Consumer error:', error)
      }
    }, this.config.consumerInterval)
  }

  /**
   * 停止消费者（内部方法，自动调用）
   */
  private stopConsumer(): void {
    if (this.consumerInterval) {
      clearInterval(this.consumerInterval)
      this.consumerInterval = null
    }
    this.consumerRunning = false
    console.log('[TaskQueue] Consumer stopped')
  }

  /**
   * 获取队列统计信息
   * 返回队列中各种状态任务的详细数量
   * 
   * 使用分离队列设计，O(1) 时间复杂度
   */
  async statistics(): Promise<QueueStats> {
    if (!this.redis) {
      return {
        failed: 0,
        pending: 0,
        completed: 0,
        processing: 0,
      }
    }

    // 并行获取各队列长度，O(1) 时间复杂度
    const [pending, processing, completed, failed] = await Promise.all([
      this.redis.lLen(this.pendingQueue),
      this.redis.lLen(this.processingQueue),
      this.redis.lLen(this.completedQueue),
      this.redis.lLen(this.failedQueue),
    ])

    return {
      pending,
      processing,
      completed,
      failed,
    }
  }

  /**
   * 清空所有队列
   */
  async clear(): Promise<void> {
    if (!this.redis) return
    await Promise.all([
      this.redis.del(this.failedQueue),
      this.redis.del(this.pendingQueue),
      this.redis.del(this.completedQueue),
      this.redis.del(this.processingQueue),
    ])
  }

  /**
   * 健康检查
   */
  async health(): Promise<boolean> {
    if (!this.redis) return false

    const result = await catchIt(() => this.redis!.ping())
    return !result.isError() && result.value === 'PONG'
  }
}
