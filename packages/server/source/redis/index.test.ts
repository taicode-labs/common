import { describe, expect, it } from 'vitest'

import { getModuleDefinition } from '../core/design/unit/define.js'
import { RedisCache } from './cache.js'
import { redisStore } from './index.js'

import type { LoggerLike } from '../core/design/unit/types.js'
import type { RedisEnv, RedisStore } from './index.js'

/**
 * `redisStore` 是 Redis 在本框架里的唯一持有者：env → 连接串、`init` 建连、`dispose` 关闭。
 * 测试只验证「构造 / 惰性 / 释放」这些 store 自己的语义，不依赖真实 Redis。
 */

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error'
  obj: unknown
  msg?: string
}

interface RecordingLogger extends LoggerLike {
  readonly entries: LogEntry[]
}

function createRecordingLogger(): RecordingLogger {
  const entries: LogEntry[] = []
  const record =
    (level: LogEntry['level']) =>
    (obj: unknown, msg?: string): void => {
      entries.push({ level, obj, msg })
    }
  return { entries, debug: record('debug'), info: record('info'), warn: record('warn'), error: record('error') }
}

const baseEnv = { ENV: 'test', API_PORT: '', LOG_LEVEL: 'info', DATABASE_URL: '' }

async function createStore(env: RedisEnv, log: LoggerLike = createRecordingLogger()): Promise<RedisStore> {
  const definition = getModuleDefinition(redisStore)
  return await definition.create({ env: { ...baseEnv, ...env }, log }) as RedisStore
}

describe('redisStore', () => {
  it('无 REDIS_URL → client 为 null，并留一条 debug 线索', async () => {
    const log = createRecordingLogger()
    const store = await createStore({ REDIS_URL: undefined }, log)

    expect(store.client).toBeNull()
    expect(log.entries.filter((entry) => entry.level === 'debug')).toHaveLength(1)
    await expect(store.connect()).resolves.toBeUndefined()
  })

  it('有 REDIS_URL → 创建客户端，但构造期不建连', async () => {
    const store = await createStore({ REDIS_URL: 'redis://127.0.0.1:6379/0' })

    expect(store.client).not.toBeNull()
    expect(store.client?.isOpen).toBe(false)
  })

  it('dispose：未建连时直接销毁客户端，不抛错、可重复调用', async () => {
    const store = await createStore({ REDIS_URL: 'redis://127.0.0.1:6379/0' })

    await expect(store.dispose()).resolves.toBeUndefined()
    await expect(store.dispose()).resolves.toBeUndefined()
  })
})

describe('redisStore.createCache', () => {
  it('无 Redis → 纯进程内 L1（不建连）', async () => {
    const store = await createStore({ REDIS_URL: undefined })

    const cache = store.createCache({ prefix: 'test:' })

    expect(cache).toBeInstanceOf(RedisCache)
    expect(cache.size).toBe(0)
  })

  it('有 Redis → 复用 store 的同一条连接', async () => {
    const store = await createStore({ REDIS_URL: 'redis://127.0.0.1:6379/0' })

    const cache = store.createCache({ prefix: 'test:', l1: false })

    expect(cache).toBeInstanceOf(RedisCache)
    expect(cache.capacity).toBe(0)
  })
})
