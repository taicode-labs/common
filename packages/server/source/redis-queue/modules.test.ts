import { defineApp, start } from '@taicode/common-base/app'
import { catchIt } from '@taicode/common-base'
import { describe, expect, it, vi } from 'vitest'

import { createEnvModule } from '../core/framework/env.js'
import { defineModule, serverLayers } from '../core/runtime/layers.js'
import { createRedisModule } from '../redis/modules.js'
import { createQueueConsumerModule, createQueueProviderModule } from './modules.js'
import { RedisQueueProvider } from './redis-queue-provider.js'

import type { RedisClientType } from 'redis'

/** 本地注册表：不靠全局 `RedisQueueRegistry` 扩展，测试自带队列键 */
interface TestRegistry {
  'module-test-queue': { value: number }
}

function createEnv() {
  return createEnvModule({ ENV: 'test', API_PORT: '', LOG_LEVEL: 'silent', DATABASE_URL: '' })
}

/** 假客户端：只提供模块构造 / 生命周期会用到的成员，不发任何网络请求 */
function createFakeClient() {
  return {
    isOpen: false,
    connect: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    eval: vi.fn(async () => 1),
  } as unknown as RedisClientType
}

/** 等价于 `createRedisModule` 的产物形状（值为 `{ client }`） */
function createFakeRedisModule(client: RedisClientType) {
  return defineModule('store', {
    name: 'redis',
    dependencies: [],
    setup: () => ({ value: { client, dispose: async () => undefined } }),
  })
}

describe('createQueueProviderModule', () => {
  it('值是 RedisQueueProvider，入队走 redis 模块的同一个客户端', async () => {
    const client = createFakeClient()
    const redis = createFakeRedisModule(client)
    const provider = createQueueProviderModule<typeof redis, TestRegistry>({
      name: 'queueProvider',
      redis,
      queueKey: 'module-test-queue',
    })
    const handle = await start(defineApp(serverLayers, [provider]))

    try {
      const value = handle.values.queueProvider
      expect(value).toBeInstanceOf(RedisQueueProvider)

      const taskId = await value.enqueue({ value: 1 })
      expect(typeof taskId).toBe('string')
      expect(client.eval).toHaveBeenCalledTimes(1)
    } finally {
      await handle.dispose()
    }
  })

  it('redis 模块没有客户端（未配置 REDIS_URL）→ 启动期报装配错误', async () => {
    const redis = createRedisModule(createEnv())
    const provider = createQueueProviderModule<typeof redis, TestRegistry>({
      name: 'queueProvider',
      redis,
      queueKey: 'module-test-queue',
    })

    await expect(start(defineApp(serverLayers, [provider]))).rejects.toThrow(/REDIS_URL/)
  })
})

describe('createQueueConsumerModule', () => {
  it('init 连接并开始消费，dispose 停止轮询但不关闭共享连接', async () => {
    const client = createFakeClient()
    const redis = createFakeRedisModule(client)
    const consumer = createQueueConsumerModule<typeof redis, TestRegistry>({
      name: 'queueConsumer',
      redis,
      queueKey: 'module-test-queue',
      // 轮询间隔拉长：测试只验证生命周期，不触发实际消费
      consumerInterval: 60_000,
      handler: async () => catchIt(() => undefined),
    })
    const handle = await start(defineApp(serverLayers, [consumer]))

    try {
      expect(client.connect).toHaveBeenCalledTimes(1)
    } finally {
      await handle.dispose()
    }

    // 客户端归 redis 模块，消费者不替持有者断开
    expect(client.disconnect).not.toHaveBeenCalled()
  })

  it('redis 模块没有客户端（未配置 REDIS_URL）→ 启动期报装配错误', async () => {
    const redis = createRedisModule(createEnv())
    const consumer = createQueueConsumerModule<typeof redis, TestRegistry>({
      name: 'queueConsumer',
      redis,
      queueKey: 'module-test-queue',
      handler: async () => catchIt(() => undefined),
    })

    await expect(start(defineApp(serverLayers, [consumer]))).rejects.toThrow(/REDIS_URL/)
  })
})
