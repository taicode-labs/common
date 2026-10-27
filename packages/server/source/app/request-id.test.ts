import { describe, expect, it } from 'vitest'

import { createRequestIdOptions, REQUEST_ID_HEADER, REQUEST_ID_LOG_LABEL } from './core/request-id.js'
import { defineServer } from './define-server.js'
import { startServer } from './start-server.js'

/**
 * `requestId` 契约（设计 §5.1 / §8）——**框架内置、锁定**。
 *
 * 入站 `x-request-id` 存在且非空 → 复用，否则 `randomUUID`；响应 header 统一回吐
 * `x-request-id`；**不进响应体**；日志字段键名统一为全拼 `requestId`。
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function createRequestIdServer() {
  return defineServer({
    service: 'request-id-test',
    title: 'Request Id Test',
    description: 'request id contract',
    database: false,
    loadConfig: () => ({}),
    services: () => ({}),
    routers: (ctx) => {
      ctx.app.get('/echo', () => ({ ok: true }))
    },
  })
}

describe('requestId（设计 §5.1 / §8）', () => {
  it('固定 header 名与日志字段名', () => {
    expect(REQUEST_ID_HEADER).toBe('x-request-id')
    expect(REQUEST_ID_LOG_LABEL).toBe('requestId')

    const options = createRequestIdOptions()
    expect(options.requestIdHeader).toBe('x-request-id')
    expect(options.requestIdLogLabel).toBe('requestId')
  })

  it('genReqId：入站值非空则复用，否则生成 UUID', () => {
    const { genReqId } = createRequestIdOptions()

    expect(genReqId({ headers: { 'x-request-id': 'abc' } })).toBe('abc')
    expect(genReqId({ headers: { 'x-request-id': ['abc', 'def'] } })).toBe('abc')
    expect(genReqId({ headers: {} })).toMatch(UUID_PATTERN)
    expect(genReqId({ headers: { 'x-request-id': '   ' } })).toMatch(UUID_PATTERN)
  })

  it('复用入站 header 并回吐到响应 header；日志绑定字段为 requestId；不进响应体', async () => {
    let bindings: Record<string, unknown> | undefined
    const server = defineServer({
      service: 'request-id-integration',
      title: 'Request Id Integration',
      description: 'request id integration',
      database: false,
      loadConfig: () => ({}),
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.addHook('onRequest', (request, _reply, done) => {
          bindings = (request.log as unknown as { bindings: () => Record<string, unknown> }).bindings()
          done()
        })
        ctx.app.get('/echo', () => ({ ok: true }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    const reused = await app.inject({ method: 'GET', url: '/echo', headers: { 'x-request-id': 'trace-abc' } })
    expect(reused.statusCode).toBe(200)
    expect(reused.headers[REQUEST_ID_HEADER]).toBe('trace-abc')
    expect(bindings).toEqual({ requestId: 'trace-abc' })
    expect(reused.body).not.toContain('trace-abc')

    const generated = await app.inject({ method: 'GET', url: '/echo' })
    expect(String(generated.headers[REQUEST_ID_HEADER])).toMatch(UUID_PATTERN)
    expect(bindings).toHaveProperty(REQUEST_ID_LOG_LABEL)

    await app.close()
  })

  it('startServer 冒烟：定义可跑、路由可用', async () => {
    const app = await startServer(createRequestIdServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/echo' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { ok: true } })

    await app.close()
  })
})
