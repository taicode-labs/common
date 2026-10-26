import type { CatchResult } from '@taicode/common-base'
import type { RedisClientType } from 'redis'

/**
 * 队列注册表（默认）
 * 
 * 支持两种使用方式：
 * 
 * **方式 1: 模块声明扩展（常规，全局生效）**
 * 
 * @example
 * ```ts
 * // types/redis-queue.d.ts
 * import '@taicode/common-server'
 * 
 * declare module '@taicode/common-server/redis-queue' {
 *   interface RedisQueueRegistry {
 *     'email-queue': { to: string; subject: string; body: string }
 *     'sms-queue': { phone: string; message: string }
 *   }
 * }
 * 
 * // 使用时自动类型检查
 * const provider = new RedisQueueProvider('email-queue', { redisUrl: '...' })
 * const consumer = new RedisQueueConsumer('email-queue', {
 *   handler: async (data) => {
 *     // data 类型自动推断为 { to: string; subject: string; body: string }
 *     console.log(data.to)
 *   }
 * })
 * ```
 * 
 * **方式 2: 泛型参数（灵活，局部使用）**
 * 
 * @example
 * ```ts
 * // 定义自定义 Registry
 * interface MyQueueRegistry {
 *   'order-queue': { orderId: string; amount: number }
 *   'notify-queue': { userId: string; message: string }
 * }
 * 
 * // 使用时传入泛型参数
 * const provider = new RedisQueueProvider<MyQueueRegistry>(
 *   'order-queue',
 *   { redisUrl: '...' }
 * )
 * 
 * const consumer = new RedisQueueConsumer<MyQueueRegistry>(
 *   'order-queue',
 *   {
 *     handler: async (data) => {
 *       // data 类型自动推断为 { orderId: string; amount: number }
 *       console.log(data.orderId)
 *     }
 *   }
 * )
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RedisQueueRegistry {
  // 用户通过 declare module 扩展此接口
}

/**
 * 任务状态
 */
export type Status = 'pending' | 'processing' | 'completed' | 'failed'

/**
 * Registry 泛型约束：接受任意以字符串为键的对象类型（含 interface / declare module 扩展）。
 *
 * 这里必须用 `any`：`Record<string, unknown>` 会拒绝没有显式索引签名的 interface，
 * 而注册表正是通过 interface / declare module 扩展的，改成 unknown 属破坏性变更。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Record<string, unknown> 会拒绝 interface 注册表，属破坏性变更
export type AnyRegistry = Record<string, any>

/**
 * 任务数据类型,支持可选的 id 字段用于幂等性
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 队列载荷是任意 JSON；改为 unknown 会要求消费方 interface 显式声明索引签名，属破坏性变更
export type TaskData = { id?: string; [key: string]: any }

/**
 * 任务数据结构
 */
export interface Task<T = TaskData> {
  id: string
  data: T
  status: Status
  retryCount: number
  maxRetries: number
  createdTime: string
  delayUntil?: number // 延迟到此时间戳（毫秒）才开始处理
  processingStartTime?: number // 开始处理的时间戳（毫秒）
}

/**
 * 队列统计信息
 */
export interface QueueStats {
  failed: number // 失败状态的任务数
  pending: number // 待处理状态的任务数
  completed: number // 已完成状态的任务数
  processing: number // 处理中状态的任务数
}

/**
 * Redis 队列基础配置
 */
export interface RedisQueueCommonConfig {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  cleanupDelay?: number // 任务数据保留时间(秒),超过此时间任务数据将被 Redis 自动清理,默认 86400 秒(24 小时)
}

/**
 * 队列生产者配置
 */
export interface RedisQueueProviderConfig {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  cleanupDelay?: number // 任务数据保留时间(秒),超过此时间任务数据将被 Redis 自动清理,默认 86400 秒(24 小时)
  processingDelay?: number // 任务入队后的延迟执行时间(毫秒),默认 0(立即执行)。设置延迟可增强幂等性去重效果,适用于短时间内可能重复提交的场景
}

/**
 * 队列消费者配置
 */
export interface RedisQueueConsumerConfig<T extends TaskData = TaskData> {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  handler: TaskHandler<T> // 任务处理器函数,必填。参数类型根据 queueKey 自动推断
  maxRetries?: number // 最大重试次数,默认 3 次
  concurrency?: number // 并发处理任务数,默认 1
  consumerInterval?: number // 消费者轮询间隔(毫秒),默认 1000ms
  processingTimeout?: number // 任务处理超时时间(毫秒),超过此时间的任务将被直接标记为失败,默认 60000ms (60秒)
  cleanupDelay?: number // 任务数据保留时间(秒),用于读取任务信息,默认 86400 秒(24 小时)
}

/**
 * 任务处理器函数
 */
export type TaskHandler<T extends TaskData = TaskData> = (data: T) => Promise<CatchResult<unknown, string>>

/**
 * 批量消费者配置
 */
export interface BatchConsumerConfig<T extends TaskData = TaskData> {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  handler: BatchTaskHandler<T> // 批量任务处理器函数,必填。参数类型根据 queueKey 自动推断
  batchSize?: number // 每批处理的任务数量,默认 10
  maxRetries?: number // 最大重试次数,默认 3 次
  concurrency?: number // 并发处理批次数,默认 1
  cleanupDelay?: number // 任务数据保留时间(秒),用于读取任务信息,默认 86400 秒(24 小时)
  consumerInterval?: number // 消费者轮询间隔(毫秒),默认 1000ms
  processingTimeout?: number // 批次处理超时时间(毫秒),超过此时间的批次将被直接标记为失败,默认 60000ms (60秒)
}

/**
 * 批量任务处理器函数
 */
export type BatchTaskHandler<T extends TaskData = TaskData> = (dataList: T[]) => Promise<CatchResult<unknown, string>>
