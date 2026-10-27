import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import { CONFIG_REFRESH_INTERVAL_MS } from './boot.js'
import { ConfigStore } from './context.js'
import { defineServer } from './define-server.js'
import { SystemError } from './errors.js'
import { generateOpenApi } from './generate-openapi.js'
import { startServer } from './start-server.js'
import { createRecordingLogger } from './test-support.js'

import type { LoggerLike, RouterContext, ServiceContext } from './types.js'

/**
 * `readConfig(key)` 契约（设计 §3.1 ② / §6 / §10-10）。
 *
 * 配置由框架周期刷新（+ Redis 失效通道），**快照会过时**，因此：
 *  - 公共契约不暴露 `config` 快照字段，改为访问器 `readConfig<Key extends keyof Config>(key)`；
 *  - **每次调用都读最新值**，刷新后立即生效；任何「构造期拷到局部变量」的写法都会拿到陈值；
 *  - 出 spec 路径（`generateOpenApi` 不调 `loadConfig`）下 `readConfig` 抛 `CONFIG_UNAVAILABLE`，
 *    故任何单元不得在构造期读配置（规则 B）。
 */

interface Configuration {
  siteName: string
  port: number
}

const configLogger: LoggerLike = createRecordingLogger()

/** 断言抛出的确为框架的 `SystemError('CONFIG_UNAVAILABLE')` */
function expectConfigUnavailable(run: () => unknown): void {
  let caught: unknown
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(SystemError.is(caught)).toBe(true)
  expect((caught as SystemError).type).toBe('CONFIG_UNAVAILABLE')
}

describe('ConfigStore.read（设计 §6 / §10-10）', () => {
  it('每次调用现读最新值：刷新后旧引用失效、新读得到新值', () => {
    const store = new ConfigStore<Configuration>(configLogger)
    store.init({ siteName: 'a', port: 1 })

    // 先拿一个值（模拟「构造期拷到局部变量」的旧引用）
    const staleSiteName = store.read('siteName')
    const stalePort = store.read('port')
    expect(staleSiteName).toBe('a')
    expect(stalePort).toBe(1)

    // 触发一次配置重载（框架周期刷新 / Redis 失效通道走同一入口）
    store.refresh({ siteName: 'b', port: 2 })

    // 旧引用不会更新（值语义）
    expect(staleSiteName).toBe('a')
    expect(stalePort).toBe(1)
    // 现读得到新值
    expect(store.read('siteName')).toBe('b')
    expect(store.read('port')).toBe(2)
  })

  it('快照未就绪（出 spec 路径）时抛 CONFIG_UNAVAILABLE', () => {
    const store = new ConfigStore<Configuration>(configLogger)
    expectConfigUnavailable(() => store.read('siteName'))
  })
})

describe('ctx.readConfig（设计 §3.1 ② / §6）', () => {
  it('删除快照字段：ctx 无 `config`，`readConfig` 仅接受 keyof Config', () => {
    // 公共契约不再有 `config` 快照字段
    expectTypeOf<ServiceContext<unknown, Configuration>>().not.toHaveProperty('config')
    // 参数类型收窄为 `keyof Config`
    expectTypeOf<
      Parameters<ServiceContext<unknown, Configuration>['readConfig']>[0]
    >().toEqualTypeOf<'siteName' | 'port'>()

    // 类型层拒绝未知键（本函数仅用于编译期断言，运行时不会执行）
    const assertUnknownKeyRejected = (ctx: ServiceContext<unknown, Configuration>): void => {
      // @ts-expect-error 'missing' 不是 keyof Configuration
      ctx.readConfig('missing')
    }
    void assertUnknownKeyRejected
  })

  it('刷新后消费点拿到新值（周期刷新入口）', async () => {
    let current: Configuration = { siteName: 'first', port: 1 }

    const server = defineServer({
      service: 'read-config-refresh',
      title: 'Read Config Refresh',
      description: 'readConfig returns the latest value after refresh',
      version: '1.0.0',
      database: false,
      loadConfig: () => current,
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.get('/site', () => ({ siteName: ctx.readConfig('siteName') }))
      },
    })

    vi.useFakeTimers()
    try {
      const app = await startServer(server, { listen: false, runWorkers: false })

      try {
        const before = await app.inject({ method: 'GET', url: '/site' })
        expect(before.json()).toMatchObject({ data: { siteName: 'first' } })

        // 触发框架周期刷新：loadConfig 重新求值 → store 刷新
        current = { siteName: 'second', port: 2 }
        await vi.advanceTimersByTimeAsync(CONFIG_REFRESH_INTERVAL_MS)

        const after = await app.inject({ method: 'GET', url: '/site' })
        expect(after.json()).toMatchObject({ data: { siteName: 'second' } })
      } finally {
        await app.close()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('出 spec 路径：readConfig 抛 CONFIG_UNAVAILABLE（构造期不读配置）', async () => {
    let captured: RouterContext<unknown, unknown, Configuration> | undefined

    const server = defineServer({
      service: 'read-config-openapi',
      title: 'Read Config OpenApi',
      description: 'readConfig is unavailable on the spec path',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({ siteName: 'spec', port: 1 }),
      services: () => ({}),
      routers: (ctx) => {
        // 只捕获 ctx，不在构造期读配置（否则 generateOpenApi 会直接失败）
        captured = ctx
      },
    })

    await generateOpenApi(server)

    expect(captured).toBeDefined()
    expectConfigUnavailable(() => captured?.readConfig('siteName'))
  })
})
