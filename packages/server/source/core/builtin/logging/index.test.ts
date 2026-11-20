import { describe, expect, it } from 'vitest'

import { createLoggerOptions } from './index.js'

import type { ConfigEnv } from '../../design/env/index.js'

function envOf(overrides: Partial<ConfigEnv> = {}): ConfigEnv {
  return {
    ENV: 'production',
    API_PORT: '8080',
    LOG_LEVEL: 'info',
    DATABASE_URL: 'postgres://user:pass@localhost:5432/app',
    ...overrides,
  }
}

function optionsOf(env: ConfigEnv, service = 'demo'): Record<string, unknown> {
  return createLoggerOptions(env, service) as Record<string, unknown>
}

describe('createLoggerOptions', () => {
  it('development / test 走同进程的 pino-pretty 流', () => {
    for (const ENV of ['development', 'test']) {
      const stream = optionsOf(envOf({ ENV })).stream as { write?: unknown } | undefined
      expect(stream).toBeDefined()
      expect(typeof stream?.write).toBe('function')
    }
  })

  it('其余环境（含未设置）保持 pino 默认 NDJSON：不传 stream', () => {
    for (const ENV of ['production', 'staging', '']) {
      expect(optionsOf(envOf({ ENV })).stream).toBeUndefined()
    }
  })

  it('service / env 是每条日志的 base 字段，并保留 pino 默认的 pid / hostname', () => {
    const base = optionsOf(envOf({ ENV: 'production' }), 'account').base as Record<string, unknown>

    expect(base).toMatchObject({ service: 'account', env: 'production', pid: process.pid })
    expect(typeof base.hostname).toBe('string')
    expect(base.hostname).not.toBe('')
  })

  it('LOG_LEVEL 为空时回落到 info', () => {
    expect(optionsOf(envOf({ LOG_LEVEL: '' })).level).toBe('info')
    expect(optionsOf(envOf({ LOG_LEVEL: 'debug' })).level).toBe('debug')
  })

  it('凭证字段一律打码', () => {
    const redact = optionsOf(envOf()).redact as { paths: string[]; censor: string }

    expect(redact.censor).toBe('[Redacted]')
    expect(redact.paths).toEqual(expect.arrayContaining(['authorization', 'cookie', '*.token']))
  })
})