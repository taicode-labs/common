import { catchIt } from '@taicode/common-base'
import { logger } from '@taicode/common-base'
import { RedisQueueCommon } from './redis-queue-common.js'
import type { RedisQueueConsumerConfig, TaskHandler, RedisQueueRegistry, Task, Status, QueueStats } from './types.js'

/**
 * Redis 队列消费者
 * 
 * 只负责消费任务,不包含入队逻辑
 * 
 * @template R Registry 类型,默认为 RedisQueueRegistry
 * @template K 队列键名类型
 * 
 * @example
 * ```ts
 * // 方式 1: 使用默认 RedisQueueRegistry
 * const consumer = new RedisQueueConsumer('email-queue', {
 *   redisUrl: 'redis://localhost:6379',
 *   concurrency: 5,
 *   handler: async (data) => {
 *     await sendEmail(data.to, data.subject)
 *     return catchIt(() => {})
 *   }
 * })
 * 
 * // 方式 2: 使用自定义 Registry
 * interface MyRegistry {
 *   'order-queue': { orderId: string; amount: number }
 * }
 * 
 * const consumer = new RedisQueueConsumer<MyRegistry, 'order-queue'>(
 *   'order-queue',
 *   {
 *     redisUrl: 'redis://localhost:6379',
 *     handler: async (data) => {
 *       logger.info(data.orderId, data.amount)
 *       return catchIt(() => {})
 *     }
 *   }
 * )
 * 
 * await consumer.connect() // 自动开始消费
 * 
 * // 获取统计信息
 * const stats = await consumer.statistics()
 * 
 * // 停止消费
 * consumer.disconnect()
 * ```
 */
export class RedisQueueConsumer<
  R extends Record<string, any> = RedisQueueRegistry,
  K extends keyof R & string = keyof R & string
> extends RedisQueueCommon {
  private consumerRunning = false
  private consumerInterval: NodeJS.Timeout | null = null
  private recoveryInterval: NodeJS.Timeout | null = null
  private processingTasks = 0 // 当前正在处理的任务数
  private processingPromises = new Set<Promise<void>>() // 跟踪所有正在处理的任务

  private readonly config: {
    handler: TaskHandler<R[K]>
    maxRetries: number
    concurrency: number
    consumerInterval: number
    processingTimeout: number
    cleanupDelay: number
  }

  constructor(queueKey: K, config: RedisQueueConsumerConfig<R[K]>) {
    // 验证必填参数
    if (!config.handler) {
      throw new Error('[RedisQueueConsumer] handler is required')
    }

    // 调用父类构造函数
    super(queueKey, {
      redisUrl: config.redisUrl,
      redisClient: config.redisClient,
      cleanupDelay: config.cleanupDelay ?? 86400,
    })

    this.config = {
      handler: config.handler,
      maxRetries: config.maxRetries ?? 3,
      concurrency: config.concurrency ?? 1,
      consumerInterval: config.consumerInterval ?? 1000,
      processingTimeout: config.processingTimeout ?? 60000,
      cleanupDelay: config.cleanupDelay ?? 86400,
    }
  }

  protected getLogPrefix(): string {
    return 'RedisQueueConsumer'
  }

  /**
   * 连接 Redis 并自动启动消费者
   */
  async connect(): Promise<void> {
    await super.connect()
    // 连接成功后启动消费者和恢复机制
    this.startConsumer()
    this.startRecovery()
  }

  /**
   * 断开 Redis 连接并停止消费者
   * 会等待所有正在处理的任务完成后再断开连接
   */
  async disconnect(): Promise<void> {
    // 先停止消费者和恢复机制，不再接受新任务
    this.stopConsumer()
    this.stopRecovery()
    
    // 等待所有正在处理的任务完成
    if (this.processingPromises.size > 0) {
      logger.info(`[RedisQueueConsumer] Waiting for ${this.processingPromises.size} tasks to complete...`)
      await Promise.allSettled(this.processingPromises)
      logger.info(`[RedisQueueConsumer] All tasks completed`)
    }
    
    // 最后断开 Redis 连接
    super.disconnect()
  }

  /**
   * 处理单个任务
   */
  private async processTask(taskId: string): Promise<void> {
    this.processingTasks++
    
    // 创建一个 Promise 来跟踪这个任务的处理过程
    const taskPromise = (async () => {
      try {
        const task = await this.getTask(taskId)
        if (!task) {
          logger.warn(`[RedisQueueConsumer] Task not found: ${taskId}`)
          return
        }

        // 任务应该是 pending 状态(Lua 脚本已确保延迟检查)
        if (task.status !== 'pending') {
          logger.info(`[RedisQueueConsumer] Task ${taskId} has invalid status (${task.status}), marking as failed`)
          await this.applyStatus(taskId, task.status, 'failed')
          return
        }

        try {
          // 任务已在 processing 队列中(由 Lua 脚本完成),只需更新状态和开始时间
          task.status = 'processing'
          task.processingStartTime = Date.now()
          
          const taskKey = `${this.queueKey}:task:${taskId}`
          await this.redis!.setEx(taskKey, this.config.cleanupDelay, JSON.stringify(task))

          // 执行任务处理器
          await this.config.handler(task.data as R[K])

          // 更新状态为完成
          await this.applyStatus(taskId, 'processing', 'completed')
          logger.info(`[RedisQueueConsumer] Task completed: ${taskId}`)
        } catch (error) {
          logger.error(`[RedisQueueConsumer] Task failed: ${taskId}`, error)

          // 检查是否需要重试
          if (task.retryCount < task.maxRetries) {
          task.retryCount++
          task.status = 'pending'
          task.processingStartTime = undefined

          const taskKey = `${this.queueKey}:task:${taskId}`
          // 使用 Lua 脚本确保原子性
          const script = `
            redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
            redis.call('LREM', KEYS[2], 0, ARGV[3])
            redis.call('RPUSH', KEYS[3], ARGV[3])
            return 1
          `
          await this.redis!.eval(script, {
            keys: [taskKey, this.processingQueue, this.pendingQueue],
            arguments: [this.config.cleanupDelay.toString(), JSON.stringify(task), taskId],
          })
          logger.info(`[RedisQueueConsumer] Task ${taskId} will retry (${task.retryCount}/${task.maxRetries})`)
        } else {
          task.status = 'failed'
          task.processingStartTime = undefined

          const taskKey = `${this.queueKey}:task:${taskId}`
          // 使用 Lua 脚本确保原子性
          const script = `
            redis.call('SETEX', KEYS[1], ARGV[1], ARGV[2])
            redis.call('LREM', KEYS[2], 0, ARGV[3])
            redis.call('RPUSH', KEYS[3], ARGV[3])
            return 1
          `
          await this.redis!.eval(script, {
            keys: [taskKey, this.processingQueue, this.failedQueue],
            arguments: [this.config.cleanupDelay.toString(), JSON.stringify(task), taskId],
          })
          logger.error(`[RedisQueueConsumer] Task ${taskId} failed after ${task.maxRetries} retries`)
        }
      }
      } finally {
        this.processingTasks--
      }
    })()
    
    // 将任务 Promise 添加到集合中
    this.processingPromises.add(taskPromise)
    
    // 任务完成后从集合中移除
    taskPromise.finally(() => {
      this.processingPromises.delete(taskPromise)
    })
    
    // 返回任务 Promise
    return taskPromise
  }

  /**
   * 启动恢复机制（内部方法，自动调用）
   */
  private startRecovery(): void {
    if (this.recoveryInterval || !this.redis) {
      return
    }

    // 立即执行一次恢复
    this.recoverStalled(this.config.processingTimeout).catch(error => {
      logger.error('[RedisQueueConsumer] Initial recovery error:', error)
    })

    // 定期检查（每 10 秒检查一次）
    this.recoveryInterval = setInterval(() => {
      this.recoverStalled(this.config.processingTimeout).catch(error => {
        logger.error('[RedisQueueConsumer] Recovery error:', error)
      })
    }, 10000)

    logger.info('[RedisQueueConsumer] Recovery mechanism started')
  }

  /**
   * 停止恢复机制（内部方法，自动调用）
   */
  private stopRecovery(): void {
    if (this.recoveryInterval) {
      clearInterval(this.recoveryInterval)
      this.recoveryInterval = null
      logger.info('[RedisQueueConsumer] Recovery mechanism stopped')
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
    logger.info(`[RedisQueueConsumer] Consumer started with concurrency: ${this.config.concurrency}`)

    // Lua 脚本: 原子化从 pending 取出任务并移到 processing(只取已到延迟时间的任务)
    const popAndMoveScript = `
      local pendingQueue = KEYS[1]
      local processingQueue = KEYS[2]
      local queueKeyPrefix = KEYS[3]
      local count = tonumber(ARGV[1])
      local currentTime = tonumber(ARGV[2])
      
      local taskIds = {}
      local checkedCount = 0
      local maxCheck = count * 3  -- 最多检查 count*3 个任务,避免无限循环
      
      while #taskIds < count and checkedCount < maxCheck do
        local taskId = redis.call('LPOP', pendingQueue)
        if not taskId then
          break
        end
        
        checkedCount = checkedCount + 1
        
        -- 获取任务详情检查延迟时间
        local taskKey = queueKeyPrefix .. ':task:' .. taskId
        local taskData = redis.call('GET', taskKey)
        
        if taskData then
          local task = cjson.decode(taskData)
          local delayUntil = task.delayUntil
          
          -- 如果没有延迟或已到延迟时间,则移到 processing
          if not delayUntil or delayUntil <= currentTime then
            redis.call('RPUSH', processingQueue, taskId)
            table.insert(taskIds, taskId)
          else
            -- 未到延迟时间,放回队列尾部
            redis.call('RPUSH', pendingQueue, taskId)
          end
        end
      end
      
      return taskIds
    `

    this.consumerInterval = setInterval(async () => {
      try {
        // 检查当前是否有可用的并发槽位
        const availableSlots = this.config.concurrency - this.processingTasks
        if (availableSlots <= 0) {
          return // 已达到并发限制，等待下一次轮询
        }

        // 使用 Lua 脚本原子化取出任务并移到 processing 队列
        const taskIds = await this.redis!.eval(popAndMoveScript, {
          keys: [this.pendingQueue, this.processingQueue, this.queueKey],
          arguments: [availableSlots.toString(), Date.now().toString()],
        }) as string[]

        // 并发处理所有任务（不等待完成）
        taskIds.forEach(taskId => {
          this.processTask(taskId).catch(error => {
            logger.error(`[RedisQueueConsumer] Unhandled error in processTask: ${taskId}`, error)
          })
        })
      } catch (error) {
        logger.error('[RedisQueueConsumer] Consumer error:', error)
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
    logger.info('[RedisQueueConsumer] Consumer stopped')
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
   * 健康检查
   */
  async health(): Promise<boolean> {
    if (!this.redis) return false

    const result = await catchIt(() => this.redis!.ping())
    return !result.isError() && result.value === 'PONG'
  }
}
