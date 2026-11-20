import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'

import { REQUEST_ID_HEADER, createRequestIdOptions, registerRequestId } from './index.js'

import type { FastifyInstance } from 'fastify'
import type { IncomingMessage } from 'node:http'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function genRequestId(headers: Record<string, string | string[] | undefined>): string {
  const options = createRequestIdOptions()
  return String(options.genReqId!({ headers } as unknown as IncomingMessage))
}

describe('createRequestIdOptions', () => {
  it('复用入站 header（trim 后）', () => {
    expect(genRequestId({ [REQUEST_ID_HEADER]: '  trace-1  ' })).toBe('trace-1')
  })

  it('数组取首个', () => {
    expect(genRequestId({ [REQUEST_ID_HEADER]: ['first', 'second'] })).toBe('first')
  })

  it('缺失或空白时生成 UUID', () => {
    const missing = genRequestId({})
    const blank = genRequestId({ [REQUEST_ID_HEADER]: '   ' })

    expect(missing).toMatch(UUID_PATTERN)
    expect(blank).toMatch(UUID_PATTERN)
    expect(blank).not.toBe(missing)
  })

  it('日志字段名走 logController', () => {
    expect(createRequestIdOptions().requestIdHeader).toBe('x-request-id')
    expect(createRequestIdOptions().logController).toBeDefined()
  })
})

describe('registerRequestId', () => {
  function createApp(): FastifyInstance {
    const app = Fastify({ logger: false, ...createRequestIdOptions() })
    registerRequestId(app)
    app.get('/echo', async (request) => ({ id: request.id }))
    return app
  }

  it('request.id 与响应 header 一致', async () => {
    const app = createApp()

    const response = await app.inject({ url: '/echo', headers: { [REQUEST_ID_HEADER]: 'trace-1' } })

    expect(response.json()).toEqual({ id: 'trace-1' })
    expect(response.headers[REQUEST_ID_HEADER]).toBe('trace-1')
  })

  it('未带 header 时生成并回吐', async () => {
    const app = createApp()

    const response = await app.inject({ url: '/echo' })
    const id = response.headers[REQUEST_ID_HEADER]

    expect(id).toMatch(UUID_PATTERN)
    expect(response.json()).toEqual({ id })
  })
})
