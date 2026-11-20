import { logger } from '@taicode/common-base'

import { defineClient } from '../core/units.js'
import { redisStore } from '../redis/index.js'
import { RedisQueueBatchConsumer } from './redis-queue-batch-consumer.js'
import { RedisQueueConsumer } from './redis-queue-consumer.js'
import { RedisQueueProvider } from './redis-queue-provider.js'

import type { AnyRegistry, BatchConsumerConfig, RedisQueueConsumerConfig, RedisQueueProviderConfig, RedisQueueRegistry, TaskData } from './types.js'
import type { RedisClientType } from '../redis/index.js'

/**
 * 队列的装配入口（`@taicode/common-server/redis-queue`）。
 *
 * 队列是 **client**：它依赖 `redisStore` 拿共享连接，自己不持有连接串、不读 env。
 * `init` 里发起连接并启动轮询（不阻塞启动），`dispose` 里先停轮询、等在途任务收尾；
 * 共享客户端由 store 统一关闭（`dispose` 逆序执行，client 早于 store）。
 *
 * 类本身也照常可用（`new RedisQueueConsumer(queue, { redisUrl })`），适合脚本 / 测试；
 * 单元工厂是服务内的标准用法。
 */

interface RedisClientHolder {
  readonly client: RedisClientType | null
}

function requireRedisClient(store: RedisClientHolder, name: string): RedisClientType {
  if (store.client === null) {
    throw new Error(`[redis-queue] "${name}" 需要 Redis 连接：请在 env 中配置 REDIS_URL（redisStore 是它的唯一持有者）`)
  }
  return store.client
}

function reportStartFailure(name: string, error: unknown): void {
  logger.error(`[redis-queue] "${name}" 启动失败（装配继续，连上后自动恢复）:`, error)
}

/** 生产者单元入参：`name` 是 ctx 上的键，`queue` 是队列键（同时决定载荷类型） */
export type RedisQueueProviderUnitOptions<Name extends string, K extends string> = Omit<RedisQueueProviderConfig, 'redisUrl' | 'redisClient'> & {
  readonly name: Name
  readonly queue: K
}

export function defineRedisQueueProvider<const Name extends string, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string>(options: RedisQueueProviderUnitOptions<Name, K>) {
  return defineClient({
    name: options.name,
    uses: [redisStore] as const,
    create(ctx): RedisQueueProvider<R, K> {
      return new RedisQueueProvider<R, K>(options.queue, {
        redisClient: requireRedisClient(ctx.stores.redis, options.name),
        cleanupDelay: options.cleanupDelay,
        processingDelay: options.processingDelay,
      })
    },
    init(provider) {
      void provider.connect().catch((error: unknown) => reportStartFailure(options.name, error))
    },
    dispose(provider) {
      provider.disconnect()
    },
  })
}

/** 消费者单元入参：`handler` 的载荷类型由 registry 的 `queue` 决定 */
export type RedisQueueConsumerUnitOptions<Name extends string, K extends string, T extends TaskData> = Omit<RedisQueueConsumerConfig<T>, 'redisUrl' | 'redisClient'> & {
  readonly name: Name
  readonly queue: K
}

export function defineRedisQueueConsumer<const Name extends string, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string>(options: RedisQueueConsumerUnitOptions<Name, K, R[K]>) {
  return defineClient({
    name: options.name,
    uses: [redisStore] as const,
    create(ctx): RedisQueueConsumer<R, K> {
      return new RedisQueueConsumer<R, K>(options.queue, {
        redisClient: requireRedisClient(ctx.stores.redis, options.name),
        handler: options.handler,
        maxRetries: options.maxRetries,
        concurrency: options.concurrency,
        consumerInterval: options.consumerInterval,
        processingTimeout: options.processingTimeout,
        cleanupDelay: options.cleanupDelay,
      })
    },
    init(consumer) {
      void consumer.connect().catch((error: unknown) => reportStartFailure(options.name, error))
    },
    async dispose(consumer) {
      await consumer.disconnect()
    },
  })
}

/** 批量消费者单元入参 */
export type RedisQueueBatchConsumerUnitOptions<Name extends string, K extends string, T extends TaskData> = Omit<BatchConsumerConfig<T>, 'redisUrl' | 'redisClient'> & {
  readonly name: Name
  readonly queue: K
}

export function defineRedisQueueBatchConsumer<const Name extends string, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string>(options: RedisQueueBatchConsumerUnitOptions<Name, K, R[K]>) {
  return defineClient({
    name: options.name,
    uses: [redisStore] as const,
    create(ctx): RedisQueueBatchConsumer<R, K> {
      return new RedisQueueBatchConsumer<R, K>(options.queue, {
        redisClient: requireRedisClient(ctx.stores.redis, options.name),
        handler: options.handler,
        batchSize: options.batchSize,
        maxRetries: options.maxRetries,
        concurrency: options.concurrency,
        consumerInterval: options.consumerInterval,
        processingTimeout: options.processingTimeout,
        cleanupDelay: options.cleanupDelay,
      })
    },
    init(consumer) {
      void consumer.connect().catch((error: unknown) => reportStartFailure(options.name, error))
    },
    async dispose(consumer) {
      await consumer.disconnect()
    },
  })
}
