import { describe, expect, it } from 'vitest'

import { createCache, createRedis } from './redis.js'
import { RedisCache } from '../../redis-cache/index.js'

import type { ConfigEnv } from '../env.js'
import type { LoggerLike } from '../types.js'

/**
 * 引导期 Redis / cache helper（N2 §2.13）。
 *
 * 全部是**惰性包装**：构造时不建连、不 ping；`REDIS_URL` 缺省时 `createRedis` 返回 `undefined`，
 * `createCache` 退回纯进程内 L1。
 */

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error'
  obj: unknown
  msg?: string
}

/** 记录型 logger：满足 `LoggerLike`，便于断言「被调用了 / 在什么级别」 */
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

/** 测试用 `ConfigEnv`（固定读取约定：`ENV` / `API_PORT` / `LOG_LEVEL` / `DATABASE_URL` / `REDIS_URL`） */
function createTestConfigEnv(overrides: Partial<ConfigEnv> = {}): ConfigEnv {
  return { ENV: 'test', API_PORT: '', LOG_LEVEL: 'info', DATABASE_URL: '', REDIS_URL: undefined, ...overrides }
}

describe('createRedis', () => {
  it('无 REDIS_URL → undefined，并留一条 debug 线索', () => {
    const log = createRecordingLogger()

    const handle = createRedis(createTestConfigEnv({ REDIS_URL: undefined }), log)

    expect(handle).toBeUndefined()
    expect(log.entries.filter((entry) => entry.level === 'debug')).toHaveLength(1)
  })

  it('有 REDIS_URL → 句柄（client + dispose），构造期不建连', () => {
    const handle = createRedis(createTestConfigEnv({ REDIS_URL: 'redis://127.0.0.1:6379/0' }))

    expect(handle).toBeDefined()
    expect(handle?.client).toBeDefined()
    expect(typeof handle?.dispose).toBe('function')
    // 惰性：尚未 connect，客户端未打开
    expect((handle?.client as { isOpen: boolean }).isOpen).toBe(false)
  })

  it('dispose：未建连时直接销毁客户端，不抛错、可重复调用', async () => {
    const handle = createRedis(createTestConfigEnv({ REDIS_URL: 'redis://127.0.0.1:6379/0' }))

    await expect(handle?.dispose()).resolves.toBeUndefined()
    await expect(handle?.dispose()).resolves.toBeUndefined()
  })
})

describe('createCache', () => {
  it('无 redis 句柄、无 REDIS_URL → 纯进程内 L1（不建连）', () => {
    const log = createRecordingLogger()

    const cache = createCache({ env: createTestConfigEnv({ REDIS_URL: undefined }), prefix: 'test:', log })

    expect(cache).toBeInstanceOf(RedisCache)
    expect(log.entries.filter((entry) => entry.level === 'debug')).toHaveLength(1)
  })

  it('复用传入的 redis 句柄（一条连接同时给 cache 与其它消费者）', () => {
    const handle = createRedis(createTestConfigEnv({ REDIS_URL: 'redis://127.0.0.1:6379/0' }))

    const cache = createCache({ env: createTestConfigEnv(), prefix: 'test:', redis: handle })

    expect(cache).toBeInstanceOf(RedisCache)
  })

  it('无句柄但有 REDIS_URL → 自建客户端（由 RedisCache 自己持有）', () => {
    const cache = createCache({
      env: createTestConfigEnv({ REDIS_URL: 'redis://127.0.0.1:6379/0' }),
      prefix: 'test:',
    })

    expect(cache).toBeInstanceOf(RedisCache)
  })
})
