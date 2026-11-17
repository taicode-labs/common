import { SystemError, UserError } from '@taicode/common-base'
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'

import { registerResponse } from './index.js'

import type { ErrorClassifier } from './index.js'

async function createApp(classifyStoreError?: ErrorClassifier) {
  const app = Fastify()
  registerResponse(app, { classifyStoreError })
  app.get('/boom', () => {
    throw new Error('store-boom')
  })
  await app.ready()
  return app
}

describe('response 存储错误分类', () => {
  it('分类器返回 UserError 时按 400 响应', async () => {
    const app = await createApp(() => new UserError('ACCOUNT_NOT_FOUND'))
    const response = await app.inject({ method: 'GET', url: '/boom' })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ status: 'ACCOUNT_NOT_FOUND', data: null })
  })

  it('分类器返回 SystemError 时按 500 响应', async () => {
    const app = await createApp(() => new SystemError('DATABASE_ERROR'))
    const response = await app.inject({ method: 'GET', url: '/boom' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toMatchObject({ status: 'DATABASE_ERROR', data: null })
  })

  it('分类器不认领时落 UNKNOWN_ERROR', async () => {
    const app = await createApp(() => null)
    const response = await app.inject({ method: 'GET', url: '/boom' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toMatchObject({ status: 'UNKNOWN_ERROR', data: null })
  })

  it('分类器返回非框架错误时落 UNKNOWN_ERROR', async () => {
    const app = await createApp((() => 'DATABASE_ERROR') as unknown as ErrorClassifier)
    const response = await app.inject({ method: 'GET', url: '/boom' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toMatchObject({ status: 'UNKNOWN_ERROR', data: null })
  })
})
