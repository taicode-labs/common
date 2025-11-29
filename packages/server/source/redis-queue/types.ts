import { CatchResult } from '@taicode/common-base'
import type { RedisClientType } from 'redis'

/**
 * 队列注册表
 * 
 * 使用 interface 合并模式来定义队列键和对应的任务数据类型
 * 
 * @example
 * ```ts
 * // 在项目中声明队列类型 (types/redis-queue.d.ts)
 * declare module '@taicode/common-server' {
 *   interface RedisQueueRegistry {
 *     'email-queue': { to: string; subject: string; body: string }
 *     'sms-queue': { phone: string; message: string }
 *     'payment-queue': { orderId: string; amount: number }
 *   }
 * }
 * 
 * // 使用时自动类型检查和推断
 * const provider = new RedisQueueProvider({
 *   queueKey: 'email-queue', // ✅ 只能使用注册的键
 * })
 * 
 * const consumer = new RedisQueueConsumer({
 *   queueKey: 'email-queue',
 *   handler: async (data) => {
 *     // data 自动推断为 { to: string; subject: string; body: string }
 *     console.log(data.to)
 *     return catchIt(() => {})
 *   }
 * })
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RedisQueueRegistry {
  // 用户通过 declare module 扩展此接口
  'test': { example: string }
}

/**
 * 任务状态
 */
export type Status = 'pending' | 'processing' | 'completed' | 'failed'

/**
 * 任务数据类型,支持可选的 id 字段用于幂等性
 */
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
  queueKey: keyof RedisQueueRegistry // 队列键名,必填且至少 6 个字符
  cleanupDelay?: number // 任务数据保留时间(秒),超过此时间任务数据将被 Redis 自动清理,默认 86400 秒(24 小时)
}

/**
 * 队列生产者配置
 */
export interface RedisQueueProviderConfig<K extends keyof RedisQueueRegistry = keyof RedisQueueRegistry> {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  queueKey: K // 队列键名,必填且至少 6 个字符。如果注册了类型,只能使用注册的键
  cleanupDelay?: number // 任务数据保留时间(秒),超过此时间任务数据将被 Redis 自动清理,默认 86400 秒(24 小时)
  processingDelay?: number // 任务入队后的延迟执行时间(毫秒),默认 0(立即执行)。设置延迟可增强幂等性去重效果,适用于短时间内可能重复提交的场景
}

/**
 * 队列消费者配置
 */
export interface RedisQueueConsumerConfig<K extends keyof RedisQueueRegistry> {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  queueKey: K // 队列键名,必填且至少 6 个字符。如果注册了类型,只能使用注册的键
  handler: TaskHandler<RedisQueueRegistry[K]> // 任务处理器函数,必填。参数类型根据 queueKey 自动推断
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
export interface BatchConsumerConfig< K extends keyof RedisQueueRegistry> {
  redisUrl?: string // Redis 连接 URL,与 redisClient 二选一
  redisClient?: RedisClientType // 外部 Redis 客户端实例,与 redisUrl 二选一
  queueKey: K // 队列键名,必填且至少 6 个字符。如果注册了类型,只能使用注册的键
  handler: BatchTaskHandler<RedisQueueRegistry[K]> // 批量任务处理器函数,必填。参数类型根据 queueKey 自动推断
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
