import { describe, expect, it } from 'vitest'

import { createLoggerOptions } from './logging.js'
import { createTestConfigEnv } from '../tests/test-support.js'

/**
 * logger 选项（设计 §5.1）。
 *
 * 日志**始终开启**：级别取 `LOG_LEVEL`（缺省 `info`）；`redact` 覆盖认证 / 密码类字段，
 * 统一替换为 `[Redacted]`。
 */

describe('createLoggerOptions', () => {
  it('level 取 LOG_LEVEL', () => {
    const options = createLoggerOptions(createTestConfigEnv({ LOG_LEVEL: 'debug' })) as {
      level: string
    }

    expect(options.level).toBe('debug')
  })

  it('LOG_LEVEL 为空串 → 退回默认 `info`', () => {
    const options = createLoggerOptions(createTestConfigEnv({ LOG_LEVEL: '' })) as { level: string }

    expect(options.level).toBe('info')
  })

  it('redact：路径清单覆盖认证 / cookie / 机密字段，censor 统一为 [Redacted]', () => {
    const options = createLoggerOptions(createTestConfigEnv()) as {
      redact: { paths: string[]; censor: string }
    }

    expect(options.redact.censor).toBe('[Redacted]')
    expect(options.redact.paths).toEqual(
      expect.arrayContaining([
        'authorization',
        'cookie',
        'set-cookie',
        'req.headers.authorization',
        'req.headers.cookie',
        '*.token',
        '*.password',
        '*.secretKey',
        '*.secretValue',
      ]),
    )
  })

  it('每次调用返回独立的 paths 数组：调用方修改不污染后续实例', () => {
    const first = createLoggerOptions(createTestConfigEnv()) as { redact: { paths: string[] } }
    first.redact.paths.push('mutated')

    const second = createLoggerOptions(createTestConfigEnv()) as { redact: { paths: string[] } }

    expect(second.redact.paths).not.toContain('mutated')
  })

  it('redact 路径清单无重复项', () => {
    const options = createLoggerOptions(createTestConfigEnv()) as { redact: { paths: string[] } }

    expect(new Set(options.redact.paths).size).toBe(options.redact.paths.length)
  })
})
