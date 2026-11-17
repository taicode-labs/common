import { defineApp, start } from '@taicode/common-base/app'
import { describe, expect, it } from 'vitest'

import { createEnvModule } from '../core/framework/env.js'
import { serverLayers } from '../core/runtime/layers.js'
import { RedisCache } from './cache.js'
import { createCacheModule, createRedisModule } from './modules.js'

function createEnv(redisUrl?: string) {
  return createEnvModule({ ENV: 'test', API_PORT: '', LOG_LEVEL: 'silent', DATABASE_URL: '', REDIS_URL: redisUrl })
}

describe('createRedisModule', () => {
  it('无 REDIS_URL → 值为 undefined（缓存可退化为 L1）', async () => {
    const handle = await start(defineApp(serverLayers, [createRedisModule(createEnv())]))

    try {
      expect(handle.values.redis).toBeUndefined()
    } finally {
      await handle.dispose()
    }
  })

  it('有 REDIS_URL → 惰性句柄：构造不建连，dispose 幂等', async () => {
    const handle = await start(defineApp(serverLayers, [createRedisModule(createEnv('redis://127.0.0.1:6379/0'))]))
    const value = handle.values.redis

    try {
      expect(value).toBeDefined()
      expect((value?.client as { isOpen: boolean }).isOpen).toBe(false)
    } finally {
      // 从未建连也能释放
      await handle.dispose()
    }

    expect((value?.client as { isOpen: boolean }).isOpen).toBe(false)
  })
})

describe('createCacheModule', () => {
  it('未配置 Redis → 纯进程内 L1，读写不碰网络', async () => {
    const redis = createRedisModule(createEnv())
    const cache = createCacheModule({ name: 'cache', redis, prefix: 'test:' })
    const handle = await start(defineApp(serverLayers, [cache]))
    const value = handle.values.cache

    try {
      expect(value).toBeInstanceOf(RedisCache)
      await value.set('k', { v: 1 })
      expect(await value.get<{ v: number }>('k')).toEqual({ v: 1 })
      // 没有远端时「可用」= 直读，不阻塞业务
      expect(value.remoteReady).toBe(true)
    } finally {
      await handle.dispose()
    }
  })

  it('配置了 Redis → 复用句柄但保持惰性（未建连时只走 L1）', async () => {
    const redis = createRedisModule(createEnv('redis://127.0.0.1:6379/0'))
    const cache = createCacheModule({ name: 'cache', redis, prefix: 'test:' })
    const handle = await start(defineApp(serverLayers, [cache]))
    const value = handle.values.cache

    try {
      expect(value.remoteReady).toBe(false)
      await value.set('k', 1)
      expect(await value.get<number>('k')).toBe(1)
    } finally {
      await handle.dispose()
    }
  })
})
