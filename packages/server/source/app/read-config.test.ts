import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import { startConfigMaintenance } from './config-maintenance.js'
import { ConfigStore } from './context.js'
import { defineServer, generateOpenApi } from './entries.js'
import { SystemError } from './errors.js'
import { createRecordingLogger } from './test-support.js'

import type { ConfigContext, LoggerLike, ServiceContext, ServicesContext } from './types.js'

/**
 * `readConfig(key)` 与配置失效通道（设计 §3.1 ② / §6 / §10-10 / §10-13）。
 *
 * 配置由 **Redis 失效通道主动触发的重载**改写（无周期轮询），**快照会过时**，因此：
 *  - 公共契约不暴露 `config` 快照字段，改为访问器 `readConfig<Key extends keyof Config>(key)`；
 *  - **每次调用都读最新值**，重载后立即生效；任何「构造期拷到局部变量」的写法都会拿到陈值；
 *  - 失效消息到达 → 重新加载配置 → 通知 `onConfigChange` 监听者；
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

    // 触发一次配置重载（Redis 失效通道走同一入口）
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

  it('配置失效：Redis 失效消息 → 重载配置并通知 onConfigChange 监听者', async () => {
    let current: Configuration = { siteName: 'first', port: 1 }

    const server = defineServer({
      service: 'read-config-invalidation',
      title: 'Read Config Invalidation',
      description: 'redis invalidation channel drives config reload',
      version: '1.0.0',
      setup: () => ({}),
      loadConfig: () => current,
      services: () => ({}),
      routers: () => undefined,
    })

    // 模拟 Redis 失效通道：捕获订阅回调，测试里手动投递一条失效消息
    let deliverInvalidation: (() => void) | undefined
    const subscriber = {
      connect: (): Promise<void> => Promise.resolve(),
      subscribe: (_channel: string, listener: () => void): Promise<unknown> => {
        deliverInvalidation = listener
        return Promise.resolve()
      },
      unsubscribe: (): Promise<unknown> => Promise.resolve(),
      destroy: (): void => undefined,
    }
    const redisClient = { duplicate: () => subscriber }

    const store = new ConfigStore<Configuration>(createRecordingLogger())
    store.init(current)
    const changes: string[] = []
    store.subscribe((next) => changes.push(next.siteName))

    const stop = startConfigMaintenance({
      enabled: true,
      server,
      configStore: store,
      configContext: {} as ConfigContext<unknown>,
      log: createRecordingLogger(),
      redisClient,
    })

    expect(deliverInvalidation).toBeDefined()

    // 外部配置已变，但失效消息未到 → 消费点仍读到旧快照（并且没有周期轮询来“补救”）
    current = { siteName: 'second', port: 2 }
    expect(store.read('siteName')).toBe('first')

    // 失效消息到达 → 重新加载 → 现读拿到新值 + 监听者被通知
    deliverInvalidation?.()
    await vi.waitFor(() => {
      expect(store.read('siteName')).toBe('second')
    })
    expect(changes).toEqual(['second'])

    await stop()
  })

  it('出 spec 路径：readConfig 抛 CONFIG_UNAVAILABLE（构造期不读配置）', async () => {
    let captured: ServicesContext<unknown, unknown, Configuration> | undefined

    const server = defineServer({
      service: 'read-config-openapi',
      title: 'Read Config OpenApi',
      description: 'readConfig is unavailable on the spec path',
      version: '1.0.0',
      setup: () => ({}),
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
