import Fastify from 'fastify'

import { createLoggerOptions } from './logging.js'
import { createRequestIdOptions } from './request-id.js'

import type { ConfigEnv } from '../env.js'
import type { FastifyInstance } from 'fastify'

/**
 * core 步骤 `createFastify`（设计 §7.1 `prepare`）。
 *
 * **总是**建 pino logger（level = `LOG_LEVEL`，默认 `info`） + 内置 `requestId`（入站 `x-request-id`
 * 复用 / `randomUUID`，日志字段 `requestId`）。`trustProxy: true` 与四家现状一致。
 */
export function createFastify(env: ConfigEnv): FastifyInstance {
  return Fastify({
    trustProxy: true,
    logger: createLoggerOptions(env),
    ...createRequestIdOptions(),
  })
}
