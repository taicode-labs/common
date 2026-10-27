import { describe, expect, it } from 'vitest'

import { defineServer, isServer, SERVER_BRAND } from './define-server.js'

/**
 * `defineServer()`（设计 §3.2）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 同一份定义可同时喂给「启动」与「出 spec」，这也是 `mode` 消失的原因。
 */

describe('defineServer 纯定义（设计 §3.2）', () => {
  it('返回带品牌字段的 Server，并原样保留配置', () => {
    let loadConfigCalls = 0
    const config = {
      service: 'define-server-test',
      title: 'Define Server Test',
      description: 'define server test',
      database: false as const,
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
    // 纯定义：不调用 loadConfig
    expect(loadConfigCalls).toBe(0)
  })

  it('isServer 只识别 defineServer 产物', () => {
    const server = defineServer({
      service: 'is-server-test',
      title: 'Is Server Test',
      description: 'is server test',
      database: false,
      loadConfig: () => ({}),
      services: () => ({}),
      routers: () => undefined,
    })

    expect(isServer(server)).toBe(true)
    expect(isServer({ __brand: 'other' })).toBe(false)
    expect(isServer(null)).toBe(false)
    expect(isServer('taicode.server')).toBe(false)
  })
})
