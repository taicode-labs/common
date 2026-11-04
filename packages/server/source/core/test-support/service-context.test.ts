import { describe, expect, it, vi } from 'vitest'

import { createTestServiceContext } from './service-context.js'

/**
 * `createTestServiceContext()` 的契约测试。
 *
 * 这个函数存在的意义是「不再有 `as unknown as XxxServiceContext`」，所以断言也围绕
 * 这三条：**提供的照常工作 / 缺省的当场点名抛错 / 释放器是真的**。
 */
interface FakeResources {
  database: { user: { count(): Promise<number> } }
  systemConfig: { getConfig(key: string): Promise<unknown> }
}

interface FakeConfig {
  featureEnabled: boolean
}

describe('createTestServiceContext', () => {
  it('提供的资源与客户端原样可用（同一个引用，不做拷贝）', () => {
    const database = { user: { count: async () => 3 } }
    const cache = { get: () => undefined }

    const ctx = createTestServiceContext<FakeResources, FakeConfig, { cache: typeof cache }>({
      resources: { database },
      clients: { cache },
    })

    expect(ctx.resources.database).toBe(database)
    expect(ctx.clients.cache).toBe(cache)
  })

  it('读取被缺省的能力时当场抛错，错误点名是哪个键', () => {
    const ctx = createTestServiceContext<FakeResources, FakeConfig>({
      resources: { database: { user: { count: async () => 0 } } },
    })

    // 提供的键正常
    expect(ctx.resources.database).toBeDefined()

    // 未提供的键：取字段那一步就抛，而不是返回 undefined 留到业务代码里炸
    expect(() => ctx.resources.systemConfig).toThrowError(/resources\.systemConfig/)
  })

  it('缺省能力抛错信息里给出补法（createTestServiceContext({ resources: { … } })）', () => {
    const ctx = createTestServiceContext<FakeResources, FakeConfig, Record<string, unknown>>()

    expect(() => ctx.clients.anything).toThrowError(/createTestServiceContext\(\{ clients: \{ anything: … \} \}\)/)
  })

  it('未给 config 时读取抛错（不会拿到 undefined）', () => {
    const ctx = createTestServiceContext<FakeResources, FakeConfig>()

    expect(() => ctx.config).toThrowError(/没有提供 config/)
  })

  it('给了 config 时按传入值返回', () => {
    const ctx = createTestServiceContext<FakeResources, FakeConfig>({
      config: { featureEnabled: true },
    })

    expect(ctx.config).toEqual({ featureEnabled: true })
  })

  it('disposer 是真实的：登记的清理会被收集并按逆序执行', async () => {
    const ctx = createTestServiceContext<FakeResources, FakeConfig>()
    const order: string[] = []

    // 模拟「服务在构造期自己登记释放」这条契约
    ctx.disposer.add(() => order.push('first'))
    ctx.disposer.add(() => order.push('second'))

    await ctx.disposer.dispose()

    expect(order).toEqual(['second', 'first'])
  })

  it('日志缺省静默；覆盖后能断言调用', () => {
    const warn = vi.fn()
    const silent = createTestServiceContext<FakeResources, FakeConfig>()
    const spying = createTestServiceContext<FakeResources, FakeConfig>({ log: { warn } })

    // 缺省实现不抛错（pino 之外不要强制测试准备 logger）
    expect(() => silent.log.warn({ a: 1 }, 'hello')).not.toThrow()

    spying.log.warn({ a: 1 }, 'hello')
    expect(warn).toHaveBeenCalledWith({ a: 1 }, 'hello')
  })
})
