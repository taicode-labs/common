import { randomUUID } from 'node:crypto'

import type { FastifyInstance } from 'fastify'

export const REQUEST_ID_HEADER = 'x-request-id'
const REQUEST_ID_LOG_LABEL = 'requestId'

/** 数组取首个；`trim` 后为空视为缺失 */
function normalizeInboundRequestId(inbound: string | string[] | undefined): string | undefined {
  const value = Array.isArray(inbound) ? inbound[0] : inbound
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 传给 `Fastify()` 的 requestId 选项：复用入站 header，缺失时生成 `randomUUID` */
export function createRequestIdOptions(): {
  requestIdHeader: string
  requestIdLogLabel: string
  genReqId: (request: { headers: Record<string, string | string[] | undefined> }) => string
} {
  return {
    requestIdHeader: REQUEST_ID_HEADER,
    requestIdLogLabel: REQUEST_ID_LOG_LABEL,
    genReqId: (request) => normalizeInboundRequestId(request.headers[REQUEST_ID_HEADER]) ?? randomUUID(),
  }
}

/** `request.id` / 日志字段 / 响应 header 三处保持一致 */
export function registerRequestId(app: FastifyInstance): void {
  app.addHook('onRequest', (request, reply, done) => {
    const inbound = request.headers[REQUEST_ID_HEADER]
    if (inbound === undefined) {
      done()
      return
    }
    const normalized = normalizeInboundRequestId(inbound) ?? randomUUID()
    if (normalized !== request.id) {
      request.id = normalized
      // 从根 logger 重建，避免 JSON 里出现重复的 requestId 键
      const log = request.server.log.child({ [REQUEST_ID_LOG_LABEL]: normalized })
      request.log = log
      reply.log = log
    }
    done()
  })

  app.addHook('onSend', (request, reply, payload, done) => {
    reply.header(REQUEST_ID_HEADER, request.id)
    done(null, payload)
  })
}
