import { hostname } from 'node:os'

import pretty from 'pino-pretty'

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

/**
 * 输出走 pino-pretty 的环境（设计 §7.5）：只看 `ENV`，不看 `NODE_ENV`、CI 标志或 TTY——
 * TTY 只决定 pretty 是否上色。其余环境（`production` / 未设置 / 其它值）输出 pino 默认 NDJSON。
 */
const PRETTY_ENVS: readonly string[] = ['development', 'test']

/**
 * `createFastify` 的 logger 选项。
 *
 * - 级别取 `LOG_LEVEL`（默认 `info`），敏感字段一律打码；
 * - `service` / `env` 是**每条日志的 base 字段**，调用点不再重复传；
 * - `development` / `test` 用**同进程**的 pino-pretty 流（`stream`，不起 worker，
 *   测试退出时不会挂住事件循环）；其余环境不传 `stream`，保持 pino 默认 NDJSON。
 *
 * pino 的默认 base 是 `{ pid, hostname }`，显式给 `base` 会整份替换，所以这里把它们原样写回。
 */
export function createLoggerOptions(env: ConfigEnv, service: string): FastifyServerOptions['logger'] {
  return {
    level: env.LOG_LEVEL || DEFAULT_LOG_LEVEL,
    base: {
      pid: process.pid,
      hostname: hostname(),
      service,
      env: env.ENV,
    },
    redact: {
      paths: [...LOG_REDACT_PATHS],
      censor: '[Redacted]',
    },
    ...(PRETTY_ENVS.includes(env.ENV)
      ? {
          stream: pretty({
            // 字段与 NDJSON 完全一致，只有渲染不同；颜色只在 TTY 下开
            colorize: process.stdout.isTTY === true,
          }),
        }
      : {}),
  }
}