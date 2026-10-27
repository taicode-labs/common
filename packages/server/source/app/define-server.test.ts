import { describe, expect, it } from 'vitest'

import { defineServer, isServer, SERVER_BRAND } from './entries.js'

import type { ServerConfig } from './types.js'

/**
 * `defineServer()`（设计 §3.2）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 同一份定义可同时喂给「启动」与「出 spec」，这也是 `mode` 消失的原因。
 */

describe('defineServer 纯定义（设计 §3.2）', () => {
  it('返回带品牌字段的 Server，并原样保留配置', () => {
    let loadConfigCalls = 0
    let setupCalls = 0
    const config = {
      service: 'define-server-test',
      title: 'Define Server Test',
      description: 'define server test',
      version: '1.0.0',
      setup: () => {
        setupCalls += 1
        return {}
      },
      loadConfig: () => {
        loadConfigCalls += 1
        return { enabled: true }
      },
      services: () => ({}),
      routers: () => undefined,
    }

    const server = defineServer(config)

    expect(server.__brand).toBe(SERVER_BRAND)
    expect(server).toMatchObject({ service: 'define-server-test', title: 'Define Server Test' })
    expect(server.services).toBe(config.services)
    expect(server.routers).toBe(config.routers)
    // 纯定义：不调用 setup / loadConfig
    expect(setupCalls).toBe(0)
    expect(loadConfigCalls).toBe(0)
  })

  it('isServer 只识别 defineServer 产物', () => {
    const server = defineServer({
      service: 'is-server-test',
      title: 'Is Server Test',
      description: 'is server test',
      version: '1.0.0',
      setup: () => ({}),
      loadConfig: () => ({}),
      services: () => ({}),
      routers: () => undefined,
    })

    expect(isServer(server)).toBe(true)
    expect(isServer({ __brand: 'other' })).toBe(false)
    expect(isServer(null)).toBe(false)
    expect(isServer('taicode.server')).toBe(false)
  })

  it('version 必填：缺 version 时 TypeScript 编译失败（无默认值）', () => {
    // 纯类型约束：这里只靠 `tsc --noEmit` 校验。若 `version` 又变回可选，
    // `@ts-expect-error` 会因「未使用」而报错，测试反而变红。
    const build = (): ServerConfig<unknown, unknown, unknown> =>
      // @ts-expect-error 缺少必填 version
      ({
        service: 'missing-version',
        title: 'Missing Version',
        description: '缺 version 必须编译失败',
        setup: () => ({}),
        loadConfig: () => ({}),
        services: () => ({}),
        routers: () => undefined,
      })

    expect(build).toBeTypeOf('function')
  })
})
