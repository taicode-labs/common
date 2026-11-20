import { createClient } from 'redis'
import { logger } from '@taicode/common-base'

import type { Status, Task, RedisQueueCommonConfig } from './types.js'
import type { RedisClientType } from 'redis'

/**
 * Redis 队列基础类
 * 封装 Provider 和 Consumer 的公共逻辑
 */
export abstract class RedisQueueCommon {
  protected redis: RedisClientType | null = null
  protected isExternalRedis: boolean = false // 是否使用外部传入的 Redis 客户端

  protected readonly queueKey: string
  protected readonly redisUrl?: string
  protected readonly cleanupDelay: number

  // 不同状态队列的键名
  protected readonly failedQueue: string
  protected readonly pendingQueue: string
  protected readonly processingQueue: string
  protected readonly completedQueue: string

  constructor(queueKey: string, config: RedisQueueCommonConfig = {}) {
    // 验证必填参数
    if (!config.redisUrl && !config.redisClient) {
      throw new Error('[RedisQueue] Either redisUrl or redisClient is required')
    }
    if (config.redisUrl && config.redisClient) {
      throw new Error('[RedisQueue] Cannot specify both redisUrl and redisClient')
    }
    if (!queueKey) {
      throw new Error('[RedisQueue] queueKey is required')
    }
    if (queueKey.length < 6) {
      throw new Error('[RedisQueue] queueKey must be at least 6 characters long')
    }

    this.redisUrl = config.redisUrl
    this.queueKey = queueKey
    this.cleanupDelay = config.cleanupDelay ?? 86400 // 24 hours

    // 初始化不同状态队列的键名
    this.failedQueue = `${queueKey}:failed`
    this.pendingQueue = `${queueKey}:pending`
    this.completedQueue = `${queueKey}:completed`
    this.processingQueue = `${queueKey}:processing`

    // 使用外部客户端或创建新客户端
    if (config.redisClient) {
      this.redis = config.redisClient
      this.isExternalRedis = true
    } else {
      this.redis = createClient({ url: this.redisUrl! })
      this.isExternalRedis = false

      // 添加错误处理
      this.redis.on('error', (err) => {
        logger.error(`[${this.getLogPrefix()}] Redis Client Error:`, err)
      })
    }
  }

  /**
   * 获取日志前缀(子类实现)
   */
  protected abstract getLogPrefix(): string

  /**
   * 连接 Redis
   */
  async connect(): Promise<void> {
    if (this.redis && !this.redis.isOpen) {
      await this.redis.connect().catch((error) => {
        logger.error(`[${this.getLogPrefix()}] Failed to connect to Redis:`, error)
        throw error
      })
    }
  }

  /**
   * 断开 Redis 连接
   */
  disconnect(): void {
    // 如果是外部传入的客户端,不主动断开连接
    if (this.isExternalRedis) {
      return
    }

    if (this.redis && this.redis.isOpen) {
      this.redis.disconnect().catch((error) => {
        logger.error(`[${this.getLogPrefix()}] Failed to disconnect:`, error)
      })
    }
  }

  /**
   * 获取任务详情
   */
  protected async getTask(taskId: string): Promise<Task | null> {
    if (!this.redis || !this.redis.isOpen) return null

    const taskKey = `${this.queueKey}:task:${taskId}`
    const taskData = await this.redis.get(taskKey)

    if (!taskData) return null

    return JSON.parse(taskData) as Task
  }

  /**
   * 根据状态获取对应的队列键
   */
  protected getQueueByStatus(status: Status): string {
    switch (status) {
      case 'pending': return this.pendingQueue
      case 'processing': return this.processingQueue
      case 'completed': return this.completedQueue
      case 'failed': return this.failedQueue
      default: return this.pendingQueue
    }
  }

  /**
   * 更新任务状态并移动到对应队列（原子操作）
   */
  protected async applyStatus(taskId: string, oldStatus: Status, newStatus: Status): Promise<void> {
    if (!this.redis || !this.redis.isOpen) return

    const task = await this.getTask(taskId)
    if (!task) return

    task.status = newStatus

    const taskKey = `${this.queueKey}:task:${taskId}`
    const oldQueue = this.getQueueByStatus(oldStatus)
    const newQueue = this.getQueueByStatus(newStatus)

    if (oldQueue !== newQueue) {
      // 使用 Lua 脚本确保原子性：更新任务 + 移动队列
      const script = `
        local taskKey = KEYS[1]
        local oldQueue = KEYS[2]
        local newQueue = KEYS[3]
        local ttl = tonumber(ARGV[1])
        local taskData = ARGV[2]
        local taskId = ARGV[3]
        
        redis.call('SETEX', taskKey, ttl, taskData)
        redis.call('LREM', oldQueue, 0, taskId)
        redis.call('RPUSH', newQueue, taskId)
        return 1
      `
      await this.redis.eval(script, {
        keys: [taskKey, oldQueue, newQueue],
        arguments: [this.cleanupDelay.toString(), JSON.stringify(task), taskId],
      })
    } else {
      // 只更新任务数据
      await this.redis.setEx(taskKey, this.cleanupDelay, JSON.stringify(task))
    }
  }

  /**
   * 批量更新任务状态（使用 Lua 脚本保证原子性）
   * 注意: 此方法会在 Lua 脚本中读取任务数据,不需要提前获取
   */
  protected async applyStatusBatch(taskIds: string[], oldStatus: Status, newStatus: Status): Promise<number> {
    if (!this.redis || !this.redis.isOpen || taskIds.length === 0) return 0

    const oldQueue = this.getQueueByStatus(oldStatus)
    const newQueue = this.getQueueByStatus(newStatus)

    // 使用 Lua 脚本批量更新状态并移动队列
    const batchUpdateScript = `
      local oldQueue = KEYS[1]
      local newQueue = KEYS[2]
      local queueKeyPrefix = ARGV[1]
      local ttl = tonumber(ARGV[2])
      local newStatus = ARGV[3]
      local updatedCount = 0
      
      -- ARGV[4], ARGV[5], ARGV[6]... 是 taskId
      for i = 4, #ARGV do
        local taskId = ARGV[i]
        local taskKey = queueKeyPrefix .. ':task:' .. taskId
        local existingData = redis.call('GET', taskKey)
        
        if existingData then
          -- 读取现有任务并更新状态
          local task = cjson.decode(existingData)
          task.status = newStatus
          redis.call('SETEX', taskKey, ttl, cjson.encode(task))
          
          -- 如果队列不同,移动任务
          if oldQueue ~= newQueue then
            redis.call('LREM', oldQueue, 0, taskId)
            redis.call('RPUSH', newQueue, taskId)
          end
          
          updatedCount = updatedCount + 1
        end
      end
      
      return updatedCount
    `

    const result = await this.redis.eval(batchUpdateScript, {
      keys: [oldQueue, newQueue],
      arguments: [
        this.queueKey,
        this.cleanupDelay.toString(),
        newStatus,
        ...taskIds,
      ],
    }) as number

    return result
  }

  /**
   * 获取队列统计信息（O(1) 时间复杂度）
   */
  async statistics(): Promise<{ pending: number; processing: number; completed: number; failed: number }> {
    if (!this.redis || !this.redis.isOpen) {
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
    if (!this.redis || !this.redis.isOpen) return false
    try {
      await this.redis.ping()
      return true
    } catch {
      return false
    }
  }

  /**
   * 恢复超时的任务
   * 检查 processing 队列中的任务，将超时的任务直接标记为失败
   * 使用 Lua 脚本批量处理以提高性能和原子性
   * 
   * @param processingTimeout 处理超时时间（毫秒）
   * @returns 恢复的任务统计 {timeoutFailed: number, cleaned: number}
   */
  protected async recoverStalled(processingTimeout: number): Promise<{ timeoutFailed: number; cleaned: number }> {
    if (!this.redis || !this.redis.isOpen) {
      return { timeoutFailed: 0, cleaned: 0 }
    }

    try {
      const processingTaskIds = await this.redis.lRange(this.processingQueue, 0, -1)
      if (processingTaskIds.length === 0) {
        return { timeoutFailed: 0, cleaned: 0 }
      }

      // 使用 Lua 脚本批量恢复超时任务
      const batchRecoveryScript = `
        local processingQueue = KEYS[1]
        local pendingQueue = KEYS[2]
        local failedQueue = KEYS[3]
        local queueKeyPrefix = ARGV[1]
        local ttl = tonumber(ARGV[2])
        local processingTimeout = tonumber(ARGV[3])
        local now = tonumber(ARGV[4])
        
        local retryCount = 0
        local failedCount = 0
        local cleanupCount = 0
        
        -- ARGV[5], ARGV[6], ARGV[7]... 是 taskId
        for i = 5, #ARGV do
          local taskId = ARGV[i]
          local taskKey = queueKeyPrefix .. ':task:' .. taskId
          local taskData = redis.call('GET', taskKey)
          
          if not taskData then
            -- 任务不存在，从队列中清理
            redis.call('LREM', processingQueue, 0, taskId)
            cleanupCount = cleanupCount + 1
          else
            local task = cjson.decode(taskData)
            local processingTime = now - (task.processingStartTime or now)
            
            -- 检查是否超时
            if processingTime > processingTimeout then
              -- 超时直接标记为失败
              task.status = 'failed'
              task.processingStartTime = nil
              
              redis.call('SETEX', taskKey, ttl, cjson.encode(task))
              redis.call('LREM', processingQueue, 0, taskId)
              redis.call('RPUSH', failedQueue, taskId)
              failedCount = failedCount + 1
            end
          end
        end
        
        return {retryCount, failedCount, cleanupCount}
      `

      const result = await this.redis.eval(batchRecoveryScript, {
        keys: [this.processingQueue, this.pendingQueue, this.failedQueue],
        arguments: [
          this.queueKey,
          this.cleanupDelay.toString(),
          processingTimeout.toString(),
          Date.now().toString(),
          ...processingTaskIds,
        ],
      }) as number[]

      const [, failedCount, cleanupCount] = result

      return { timeoutFailed: failedCount, cleaned: cleanupCount }
    } catch (error) {
      const logPrefix = this.getLogPrefix()
      logger.error(`[${logPrefix}] Failed to recover stalled tasks:`, error)
      return { timeoutFailed: 0, cleaned: 0 }
    }
  }
}
