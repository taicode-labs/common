import { SystemError } from '@taicode/common-base'

import { normalizeLogger } from '../core/logger.js'
import { defineModule } from '../core/runtime/layers.js'
import { RedisQueueBatchConsumer } from './redis-queue-batch-consumer.js'
import { RedisQueueConsumer } from './redis-queue-consumer.js'
import { RedisQueueProvider } from './redis-queue-provider.js'

import type { AnyModule } from '@taicode/common-base/app'
import type { RedisClientType } from 'redis'
import type { AnyRegistry, BatchTaskHandler, RedisQueueRegistry, TaskData, TaskHandler } from './types.js'

/** 队列模块共用的入参：一个 `redis` 模块 + 队列键 */
interface QueueModuleBase<Redis extends AnyModule = AnyModule> {
  /** 模块名（同一图里每队列一个实例，必须唯一） */
  readonly name: string
  /** `createRedisModule()` 的产物（或其他值形如 `RedisHandle` 的 `store` 模块） */
  readonly redis: Redis
  /** 队列键（`<queueKey>:pending` 等四组键的前缀）；至少 6 个字符 */
  readonly queueKey: string
  /** 任务数据保留时间（秒）；默认 86400（24 小时） */
  readonly cleanupDelay?: number
}

/**
 * 从依赖值解析出 Redis 客户端。
 *
 * 队列没有 Redis 就不能工作（不像缓存可以退化成 L1），因此这里**抛装配错误**而不是降级：
 * 启动时明确失败，好过一个「看起来在跑、其实不消费」的进程。
 */
function resolveRedisClient(value: unknown, moduleName: string): RedisClientType {
  const client = (value as { client?: RedisClientType } | undefined)?.client

  if (client === undefined) {
    throw new SystemError(
      'INTERNAL_SERVER_ERROR',
      undefined,
      `[${moduleName}] 依赖的 redis 模块没有客户端：请配置 REDIS_URL（队列不支持无 Redis 运行）`,
    )
  }

  return client
}

export interface QueueProviderModuleOptions<Redis extends AnyModule = AnyModule, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string> extends QueueModuleBase<Redis> {
  readonly queueKey: K
  /** 入队后的延迟执行时间（毫秒），默认 0 */
  readonly processingDelay?: number
}

/**
 * 队列生产者模块（`client` 层）。
 *
 * 只持有入队能力；连接归 `redis` 模块，本模块不建连、不释放连接。
 *
 * ```ts
 * const redis = createRedisModule(env)
 * const emailQueue = createQueueProviderModule({ name: 'emailQueue', redis, queueKey: 'email-queue' })
 * // 路由模块依赖它：deps.emailQueue.enqueue(...)
 * ```
 */
export function createQueueProviderModule<Redis extends AnyModule, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string>(options: QueueProviderModuleOptions<Redis, R, K>) {
  return defineModule('client', {
    name: options.name,
    dependencies: [options.redis] as [Redis],
    setup: ({ deps }) => {
      const client = resolveRedisClient((deps as unknown as Record<string, unknown>)[options.redis.name], options.name)

      return {
        value: new RedisQueueProvider<R, K>(options.queueKey, {
          redisClient: client,
          processingDelay: options.processingDelay,
          cleanupDelay: options.cleanupDelay,
        }),
      }
    },
  })
}

export type QueueProviderModule<Redis extends AnyModule = AnyModule> = ReturnType<typeof createQueueProviderModule<Redis>>

export interface QueueConsumerModuleOptions<Redis extends AnyModule = AnyModule, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string> extends QueueModuleBase<Redis> {
  readonly queueKey: K
  /** 任务处理器（返回值决定任务成败） */
  readonly handler: TaskHandler<R[K] extends TaskData ? R[K] : TaskData>
  /** 最大重试次数，默认 3 */
  readonly maxRetries?: number
  /** 并发处理任务数，默认 1 */
  readonly concurrency?: number
  /** 轮询间隔（毫秒），默认 1000 */
  readonly consumerInterval?: number
  /** 单任务处理超时（毫秒），默认 60000 */
  readonly processingTimeout?: number
}

/**
 * 队列消费者模块（`service` 层）。
 *
 * `init` → `connect()`（连接并开始轮询），`dispose` → `disconnect()`（停止轮询、等待在途任务）。
 * 消费者启动失败（Redis 不可达）会**直接让启动失败**：只吞掉错误会让「进程在跑但不消费」
 * 变成一个没人发现的故障。
 */
export function createQueueConsumerModule<Redis extends AnyModule, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string>(options: QueueConsumerModuleOptions<Redis, R, K>) {
  return defineModule('service', {
    name: options.name,
    dependencies: [options.redis] as [Redis],
    setup: ({ deps, log }) => {
      const client = resolveRedisClient((deps as unknown as Record<string, unknown>)[options.redis.name], options.name)

      const consumer = new RedisQueueConsumer<R, K>(options.queueKey, {
        redisClient: client,
        handler: options.handler,
        maxRetries: options.maxRetries,
        concurrency: options.concurrency,
        consumerInterval: options.consumerInterval,
        processingTimeout: options.processingTimeout,
        cleanupDelay: options.cleanupDelay,
      })

      return {
        value: consumer,
        init: async () => {
          try {
            await consumer.connect()
          } catch (error) {
            // 补充模块名：队列类自己的日志用类名前缀，装配视角需要知道是哪条队列
            normalizeLogger(log).error({ error }, `[${options.name}] 消费者连接失败`)
            throw error
          }
        },
        dispose: async () => {
          await consumer.disconnect()
        },
      }
    },
  })
}

export type QueueConsumerModule<Redis extends AnyModule = AnyModule> = ReturnType<typeof createQueueConsumerModule<Redis>>

export interface QueueBatchConsumerModuleOptions<Redis extends AnyModule = AnyModule, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string> extends QueueModuleBase<Redis> {
  readonly queueKey: K
  /** 批量任务处理器 */
  readonly handler: BatchTaskHandler<R[K] extends TaskData ? R[K] : TaskData>
  /** 每批任务数，默认 10 */
  readonly batchSize?: number
  /** 最大重试次数，默认 3 */
  readonly maxRetries?: number
  /** 并发处理批次数，默认 1 */
  readonly concurrency?: number
  /** 轮询间隔（毫秒），默认 1000 */
  readonly consumerInterval?: number
  /** 单批处理超时（毫秒），默认 60000 */
  readonly processingTimeout?: number
}

/** 批量队列消费者模块（`service` 层）：语义同 {@link createQueueConsumerModule} */
export function createQueueBatchConsumerModule<Redis extends AnyModule, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string>(options: QueueBatchConsumerModuleOptions<Redis, R, K>) {
  return defineModule('service', {
    name: options.name,
    dependencies: [options.redis] as [Redis],
    setup: ({ deps, log }) => {
      const client = resolveRedisClient((deps as unknown as Record<string, unknown>)[options.redis.name], options.name)

      const consumer = new RedisQueueBatchConsumer<R, K>(options.queueKey, {
        redisClient: client,
        handler: options.handler,
        batchSize: options.batchSize,
        maxRetries: options.maxRetries,
        concurrency: options.concurrency,
        consumerInterval: options.consumerInterval,
        processingTimeout: options.processingTimeout,
        cleanupDelay: options.cleanupDelay,
      })

      return {
        value: consumer,
        init: async () => {
          try {
            await consumer.connect()
          } catch (error) {
            normalizeLogger(log).error({ error }, `[${options.name}] 批量消费者连接失败`)
            throw error
          }
        },
        dispose: async () => {
          await consumer.disconnect()
        },
      }
    },
  })
}

export type QueueBatchConsumerModule<Redis extends AnyModule = AnyModule> = ReturnType<typeof createQueueBatchConsumerModule<Redis>>
