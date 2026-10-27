import { randomUUID } from 'node:crypto'

import type { FastifyInstance } from 'fastify'

/**
 * core `requestId`（设计 §5.1 / §8）——**框架内置、锁定、不可替换/修改**。
 *
 * 入站 header（固定 `x-request-id`）存在且非空 → 复用，否则用 `randomUUID` 写入 `request.id`；
 * **响应统一回吐 `reply.header('x-request-id', request.id)`**（进日志 + 进响应 header，
 * **不进响应体**）；日志字段键名统一为全拼 `requestId`。
 */

export const REQUEST_ID_HEADER = 'x-request-id'
export const REQUEST_ID_LOG_LABEL = 'requestId'

/** 传给 `Fastify()` 的 requestId 相关选项 */
export function createRequestIdOptions(): {
  requestIdHeader: string
  requestIdLogLabel: string
  genReqId: (request: { headers: Record<string, string | string[] | undefined> }) => string
} {
  return {
    requestIdHeader: REQUEST_ID_HEADER,
    requestIdLogLabel: REQUEST_ID_LOG_LABEL,
    genReqId: (request) => {
      const inbound = request.headers[REQUEST_ID_HEADER]
      const value = Array.isArray(inbound) ? inbound[0] : inbound
      return value !== undefined && value.trim() !== '' ? value : randomUUID()
    },
  }
}

/** 注册响应回吐 header 的钩子（进日志 + 进响应 header，不进响应体） */
export function registerRequestId(app: FastifyInstance): void {
  app.addHook('onSend', (request, reply, payload, done) => {
    reply.header(REQUEST_ID_HEADER, request.id)
    done(null, payload)
  })
}
