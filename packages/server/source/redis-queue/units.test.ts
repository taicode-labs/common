import { describe, expect, it } from 'vitest'

import { defineConfig, getModuleDefinition } from '../core/units.js'
import { redisStore } from '../redis/index.js'
import { defineRedisQueueBatchConsumer, defineRedisQueueConsumer, defineRedisQueueProvider } from './units.js'
import { RedisQueueBatchConsumer } from './redis-queue-batch-consumer.js'
import { RedisQueueConsumer } from './redis-queue-consumer.js'
import { RedisQueueProvider } from './redis-queue-provider.js'

import type { LoggerLike } from '../core/types.js'
import type { RedisClientType } from '../redis/index.js'

// 队列单元的分层：producer 是出站句柄（client），consumer 是有生命周期的业务过程（service）
declare module './types.js' {
  interface RedisQueueRegistry {
    'test:unit:queue': { value: number }
  }
}

const log: LoggerLike = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined }

const queueSettings = defineConfig({ name: 'queueSettings', create: () => ({ prefix: 'test:' }) })

const provider = defineRedisQueueProvider({ name: 'testProducer', queue: 'test:unit:queue' })
const consumer = defineRedisQueueConsumer({ name: 'testWorker', queue: 'test:unit:queue', handler: async () => undefined })
const batchConsumer = defineRedisQueueBatchConsumer({ name: 'testBatchWorker', queue: 'test:unit:queue', handler: async () => undefined })
// handler 的第二个参数是本单元的 ctx：extra `uses` 会出现在对应视图里（类型层验证）
const dependentConsumer = defineRedisQueueConsumer({
  name: 'testDependentWorker',
  queue: 'test:unit:queue',
  uses: [queueSettings] as const,
  handler: async (data, ctx) => {
    const prefix: string = ctx.configs.queueSettings.prefix
    const value: number = data.value
    expect([prefix, value]).toEqual(['test:', 1])
  },
})

describe('queue units', () => {
  it('producer 是 client，并固定依赖 redisStore', () => {
    const definition = getModuleDefinition(provider)

    expect(definition.kind).toBe('client')
    expect(definition.uses).toEqual([redisStore])
  })

  it('consumer / batch consumer 是 service，并固定依赖 redisStore', () => {
    for (const unit of [consumer, batchConsumer]) {
      const definition = getModuleDefinition(unit)

      expect(definition.kind).toBe('service')
      expect(definition.uses[0]).toBe(redisStore)
    }
  })

  it('handler 的 extra uses 进入 service ctx', () => {
    const definition = getModuleDefinition(dependentConsumer)

    expect(definition.kind).toBe('service')
    expect(definition.uses).toEqual([redisStore, queueSettings])
  })

  it('三个单元都复用 store 的连接，而不是自建客户端', () => {
    const client = {} as RedisClientType
    const ctx = { log, stores: { redis: { client } }, configs: {}, clients: {}, services: {} }

    expect(getModuleDefinition(provider).create(ctx)).toBeInstanceOf(RedisQueueProvider)
    expect(getModuleDefinition(consumer).create(ctx)).toBeInstanceOf(RedisQueueConsumer)
    expect(getModuleDefinition(batchConsumer).create(ctx)).toBeInstanceOf(RedisQueueBatchConsumer)
  })
})
