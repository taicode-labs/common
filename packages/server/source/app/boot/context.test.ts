import { describe, expect, it } from 'vitest'

import {
  createConfigContext,
  createConfigHolder,
  createMiddlewareContext,
  createResourcesContext,
  createRouterContext,
  createServiceContext,
  liveResources,
  readConfigKey,
  requireConfig,
} from './context.js'
import { SystemError } from '../errors.js'
import { createRecordingLogger, createTestConfigEnv } from '../tests/test-support.js'

import type { AppInstance } from '../types.js'
import type { Disposer } from '@taicode/common-base'

/**
 * 分阶段 ctx 的运行时构造（N1 §2）。
 *
 * 每个槽位拿到的是**字段最小集合**的普通对象；`config` 用 getter 暴露，出 spec 路径
 * （`generateOpenApi` 不跑 `config` 槽位）读到它时抛 `SystemError('CONFIG_UNAVAILABLE')`。
 * 这里按「字段最小集」逐槽位断言：多字段 / 少字段都会失败。
 */

const env = createTestConfigEnv()
const log = createRecordingLogger()
const disposer = { add: () => undefined, dispose: async () => undefined } as unknown as Disposer
const app = {} as AppInstance

/** 取对象自身可枚举键（getter 也算） */
function keysOf(value: object): string[] {
  return Object.keys(value).sort()
}

describe('liveResources', () => {
  it('剔除值为 false 的键（编译期静态关闭的运行时镜像）', () => {
    const live = liveResources({ database: { tag: 'db' }, cache: false, mailer: false })

    expect(Object.keys(live).sort()).toEqual(['database'])
    expect(live.database).toEqual({ tag: 'db' })
  })

  it('保留 undefined / null（显式可选的键必须仍在，运行时缺省语义不变）', () => {
    const live = liveResources({ a: undefined, b: null, c: 0, d: '' })

    expect(Object.keys(live).sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(live).toEqual({ a: undefined, b: null, c: 0, d: '' })
  })

  it('不改动入参对象', () => {
    const source = { cache: false, database: {} }

    liveResources(source)

    expect(Object.keys(source).sort()).toEqual(['cache', 'database'])
  })
})

describe('requireConfig / ConfigHolder', () => {
  it('holder 初始为空；未就绪时抛 SystemError(CONFIG_UNAVAILABLE)', () => {
    const holder = createConfigHolder<{ feature: string }>()

    expect(holder.current).toBeUndefined()
    let caught: unknown
    try {
      requireConfig(holder)
    } catch (error) {
      caught = error
    }

    expect(SystemError.is(caught)).toBe(true)
    const systemError = caught as SystemError
    expect(systemError.type).toBe('CONFIG_UNAVAILABLE')
    expect(systemError.status).toBe(500)
    expect(systemError.message).toContain('配置尚未就绪')
  })

  it('写入后原样返回（不做拷贝 / 不做形状校验）', () => {
    const holder = createConfigHolder<{ feature: string }>()
    const config = { feature: 'on' }
    holder.current = config

    expect(requireConfig(holder)).toBe(config)
  })
})

describe('readConfigKey', () => {
  it('按已知键取值；非对象 / 缺键 → undefined', () => {
    expect(readConfigKey({ server: { domain: 'a.example' } }, 'server')).toEqual({ domain: 'a.example' })
    expect(readConfigKey({}, 'server')).toBeUndefined()
    expect(readConfigKey(undefined, 'server')).toBeUndefined()
  })
})

describe('各槽位 ctx 的字段最小集', () => {
  it('resources：env + log + disposer + registerClassifyError', () => {
    const context = createResourcesContext({ env, log, disposer, registerClassifyError: () => undefined })

    expect(keysOf(context)).toEqual(['disposer', 'env', 'log', 'registerClassifyError'])
    expect(context.env).toBe(env)
    expect(context.log).toBe(log)
    expect(context.disposer).toBe(disposer)
  })

  it('config：env + log + disposer + resources', () => {
    const resources = { database: {} }
    const context = createConfigContext({ env, log, disposer, resources })

    expect(keysOf(context)).toEqual(['disposer', 'env', 'log', 'resources'])
    expect(context.resources).toBe(resources)
  })

  it('service：log + disposer + resources + config（无 env、无 services）', () => {
    const holder = createConfigHolder<{ feature: string }>()
    holder.current = { feature: 'on' }
    const resources = { database: {} }
    const context = createServiceContext({ log, disposer, resources, holder })

    expect(keysOf(context)).toEqual(['config', 'disposer', 'log', 'resources'])
    expect(context.config).toEqual({ feature: 'on' })
  })

  it('middleware：app + log + disposer + services + config（无 resources / env）', () => {
    const holder = createConfigHolder<{ feature: string }>()
    holder.current = { feature: 'on' }
    const services = { ledger: {} }
    const context = createMiddlewareContext({ app, log, disposer, services, holder })

    expect(keysOf(context)).toEqual(['app', 'config', 'disposer', 'log', 'services'])
    expect(context.app).toBe(app)
    expect(context.services).toBe(services)
  })

  it('router：app + log + disposer + services（无 resources / env / config）', () => {
    const services = { ledger: {} }
    const context = createRouterContext({ app, log, disposer, services })

    expect(keysOf(context)).toEqual(['app', 'disposer', 'log', 'services'])
  })

  it('config 是惰性 getter：构造期不读配置，读到未就绪才抛', () => {
    const holder = createConfigHolder<{ feature: string }>()

    const context = createServiceContext({ log, disposer, resources: {}, holder })

    // 构造完成后 holder 仍为空 —— 构造期没有触发读取
    expect(holder.current).toBeUndefined()
    expect(() => context.config).toThrow(SystemError)
  })

  it('config getter 每次调用现读 holder（刷新后即生效，可被替换）', () => {
    const holder = createConfigHolder<{ feature: string }>()
    holder.current = { feature: 'v1' }
    const context = createServiceContext({ log, disposer, resources: {}, holder })

    expect(context.config).toEqual({ feature: 'v1' })

    holder.current = { feature: 'v2' }
    expect(context.config).toEqual({ feature: 'v2' })
  })
})
