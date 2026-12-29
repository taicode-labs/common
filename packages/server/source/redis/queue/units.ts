import { logger } from '@taicode/common-base'

import { defineClient, defineService } from '../../core/design/unit/define.js'
import { redisStore } from '../units.js'
import { RedisQueueBatchConsumer } from './batch-consumer.js'
import { RedisQueueConsumer } from './consumer.js'
import { RedisQueueProvider } from './provider.js'

import type { ClientUnit, ConfigUnit, ServiceContextFor, ServiceUnit, StoreUnit } from '../../core/design/unit/define.js'
import type { AnyRegistry, RedisQueueBatchConsumerConfig, RedisQueueConsumerConfig, RedisQueueProviderConfig, RedisQueueRegistry, RedisQueueTaskData } from './types.js'
import type { RedisClientType } from '../types.js'

/**
 * 队列的装配入口（`@taicode/common-server/redis-queue`）。
 *
 * 角色分两层：
 *
 * - **producer 是 client**：出站句柄，被 service / route 通过 `uses` 取用。
 * - **consumer 是 service**：有生命周期的业务过程——`init` 起轮询、`dispose` 停轮询并等在途任务；
 *   handler 是业务逻辑，可以 `uses` 别的 service，并从第二个参数拿到本单元的 ctx。
 *
 * 两者都依赖 `redisStore` 拿共享连接，自己不持有连接串、不读 env；共享客户端由 store
 * 统一关闭（`dispose` 逆序执行：services → clients → stores）。
 *
 * 类本身也照常可用（`new RedisQueueConsumer(queue, { redisUrl })`），适合脚本 / 测试；
 * 单元工厂是服务内的标准用法。
 */

interface RedisClientHolder {
  readonly client: RedisClientType | null
}

type ServiceUses = readonly (StoreUnit | ConfigUnit | ClientUnit | ServiceUnit)[]

function requireRedisClient(stores: object, name: string): RedisClientType {
  // `uses` 的变长元组在泛型体内无法被 `ViewOf` 展开成具体键，这里按构造保证它一定含 redisStore
  const store = (stores as { readonly redis: RedisClientHolder }).redis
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
        redisClient: requireRedisClient(ctx.stores, options.name),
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

/**
 * 消费者单元入参：`handler` 的载荷类型由 registry 的 `queue` 决定。
 *
 * `uses` 是 handler 额外依赖的单元（service 层可以依赖 service / client / config / store）；
 * `redisStore` 始终自动包含，`ctx.stores.redis` 与 `ctx.log` 无需声明。
 */
export type RedisQueueConsumerUnitOptions<Name extends string, K extends string, T extends RedisQueueTaskData, Uses extends ServiceUses = readonly []> = Omit<RedisQueueConsumerConfig<T>, 'redisUrl' | 'redisClient' | 'handler'> & {
  readonly name: Name
  readonly queue: K
  readonly uses?: Uses
  readonly handler: (data: T, ctx: ServiceContextFor<readonly [typeof redisStore, ...Uses]>) => Promise<unknown>
}

export function defineRedisQueueConsumer<const Name extends string, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string, const Uses extends ServiceUses = readonly []>(options: RedisQueueConsumerUnitOptions<Name, K, R[K], Uses>) {
  const uses: readonly [typeof redisStore, ...Uses] = [redisStore, ...(options.uses ?? []) as Uses]
  return defineService({
    name: options.name,
    uses,
    create(ctx): RedisQueueConsumer<R, K> {
      return new RedisQueueConsumer<R, K>(options.queue, {
        redisClient: requireRedisClient(ctx.stores, options.name),
        handler: (data) => options.handler(data, ctx),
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

/** 批量消费者单元入参：`handler` 收到一批载荷 */
export type RedisQueueBatchConsumerUnitOptions<Name extends string, K extends string, T extends RedisQueueTaskData, Uses extends ServiceUses = readonly []> = Omit<RedisQueueBatchConsumerConfig<T>, 'redisUrl' | 'redisClient' | 'handler'> & {
  readonly name: Name
  readonly queue: K
  readonly uses?: Uses
  readonly handler: (dataList: T[], ctx: ServiceContextFor<readonly [typeof redisStore, ...Uses]>) => Promise<unknown>
}

export function defineRedisQueueBatchConsumer<const Name extends string, R extends AnyRegistry = RedisQueueRegistry, K extends keyof R & string = keyof R & string, const Uses extends ServiceUses = readonly []>(options: RedisQueueBatchConsumerUnitOptions<Name, K, R[K], Uses>) {
  const uses: readonly [typeof redisStore, ...Uses] = [redisStore, ...(options.uses ?? []) as Uses]
  return defineService({
    name: options.name,
    uses,
    create(ctx): RedisQueueBatchConsumer<R, K> {
      return new RedisQueueBatchConsumer<R, K>(options.queue, {
        redisClient: requireRedisClient(ctx.stores, options.name),
        handler: (dataList) => options.handler(dataList, ctx),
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
