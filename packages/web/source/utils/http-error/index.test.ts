import { describe, expect, it } from 'vitest'

import { errorInterceptor, HttpError, isHttpError } from './index.js'

describe('HttpError', () => {
  it('keeps request and response facts', () => {
    const error = new HttpError({
      status: 403,
      code: 'PERMISSION_DENIED',
      body: { message: '无权访问' },
      request: { method: 'GET', url: 'http://localhost/test' },
    })

    expect(error.message).toBe('无权访问')
    expect(error.status).toBe(403)
    expect(error.code).toBe('PERMISSION_DENIED')
    expect(error.request.method).toBe('GET')
    expect(isHttpError(error)).toBe(true)
  })

  it('falls back to the HTTP status when the body has no message', () => {
    const error = new HttpError({
      status: 500,
      code: undefined,
      body: undefined,
      request: { method: 'POST', url: 'http://localhost/test' },
    })

    expect(error.message).toBe('HTTP 500')
  })
})

describe('errorInterceptor', () => {
  it('passes successful responses through', async () => {
    const response = new Response('ok', { status: 200 })
    const request = new Request('http://localhost/test')

    await expect(errorInterceptor(response, request)).resolves.toBe(response)
  })

  it('parses JSON business codes', async () => {
    const response = new Response(JSON.stringify({
      status: 'SESSION_EXPIRED',
      message: '会话已失效',
    }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    })
    const request = new Request('http://localhost/test')

    await expect(errorInterceptor(response, request)).rejects.toMatchObject({
      status: 401,
      code: 'SESSION_EXPIRED',
      message: '会话已失效',
    })
  })

  it('keeps plain-text error bodies', async () => {
    const response = new Response('gateway unavailable', { status: 503 })
    const request = new Request('http://localhost/test')

    await expect(errorInterceptor(response, request)).rejects.toMatchObject({
      status: 503,
      code: undefined,
      body: 'gateway unavailable',
    })
  })
})
