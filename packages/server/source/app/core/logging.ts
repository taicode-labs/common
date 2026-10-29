import { DEFAULT_LOG_LEVEL } from '../env.js'

import type { ConfigEnv } from '../env.js'
import type { FastifyServerOptions } from 'fastify'

/**
 * core `logging`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * `createFastify` **总是**建 pino logger（级别取 `LOG_LEVEL`，默认 `info`）；原 `logging: false`
 * 开关随 `CoreOptions` 一并删除，日志始终开启，不再由 `debug` 控制。
 */

/** 默认 `redact` 路径（设计 §5.1） */
export const LOG_REDACT_PATHS = [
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

/** 构造 Fastify 的 logger 选项 */
export function createLoggerOptions(env: ConfigEnv): FastifyServerOptions['logger'] {
  return {
    level: env.LOG_LEVEL || DEFAULT_LOG_LEVEL,
    redact: {
      paths: [...LOG_REDACT_PATHS],
      censor: '[Redacted]',
    },
  }
}
