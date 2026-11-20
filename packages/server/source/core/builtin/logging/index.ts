import { DEFAULT_LOG_LEVEL } from '../../design/env/index.js'

import type { ConfigEnv } from '../../design/env/index.js'
import type { FastifyServerOptions } from 'fastify'

/** 默认 `redact` 路径 */
const LOG_REDACT_PATHS = [
  'authorization',
  'cookie',
  'set-cookie',
  'req.headers.authorization',
  'req.headers.cookie',
  '*.token',
  '*.password',
  '*.secretKey',
  '*.secretValue',
] as const

/** `createFastify` 的 logger 选项：级别取 `LOG_LEVEL`，敏感字段一律打码 */
export function createLoggerOptions(env: ConfigEnv): FastifyServerOptions['logger'] {
  return {
    level: env.LOG_LEVEL || DEFAULT_LOG_LEVEL,
    redact: {
      paths: [...LOG_REDACT_PATHS],
      censor: '[Redacted]',
    },
  }
}
