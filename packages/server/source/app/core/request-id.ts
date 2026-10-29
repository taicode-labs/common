import { randomUUID } from 'node:crypto'

import type { FastifyInstance } from 'fastify'

/**
 * core `requestId`（设计 §5.1 / §8）——**框架内置、锁定、不可替换/修改**。
 *
 * 入站 header（固定 `x-request-id`）存在且**非空** → 复用，否则用 `randomUUID` 写入 `request.id`；
 * **响应统一回吐 `reply.header('x-request-id', request.id)`**（进日志 + 进响应 header，
 * **不进响应体**）；日志字段键名统一为全拼 `requestId`。
 *
 * 归一语义（实现裁定 §10-8）：入站值 **trim 后为空**视为缺失 → 重新生成 `randomUUID`；
 * 非空则 **trim 后复用**。Fastify 的 `requestIdHeader` 对**已存在**的 header 直接取用
 * （`headers[name] || genReqId`），故空白串（`'   '`）会原样透传、带空格的也会保留——由下面的
 * `onRequest` 钩子在链路最前补齐归一，并同步 `request.id` / 日志字段 / 响应 header。
 */

export const REQUEST_ID_HEADER = 'x-request-id'
export const REQUEST_ID_LOG_LABEL = 'requestId'

/** 归一化入站 header 值（设计 §5.1）：数组取首个；**trim 后为空视为缺失**（返回 `undefined`） */
export function normalizeInboundRequestId(inbound: string | string[] | undefined): string | undefined {
  const value = Array.isArray(inbound) ? inbound[0] : inbound
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 传给 `Fastify()` 的 requestId 相关选项 */
export function createRequestIdOptions(): {
  requestIdHeader: string
  requestIdLogLabel: string
  genReqId: (request: { headers: Record<string, string | string[] | undefined> }) => string
} {
  return {
    requestIdHeader: REQUEST_ID_HEADER,
    requestIdLogLabel: REQUEST_ID_LOG_LABEL,
    // Fastify 仅在「入站 header 缺失 / 为空串」时调用它（空白串为真值，走 `requestIdHeader` 短路）
    genReqId: (request) => normalizeInboundRequestId(request.headers[REQUEST_ID_HEADER]) ?? randomUUID(),
  }
}

/**
 * 注册 `requestId` 钩子（设计 §5.1 / §8）：
 *
 * ① `onRequest` 归一化入站 `x-request-id`——`trim` 后为空 → 重新 `randomUUID`，非空 → `trim` 后复用。
 * ② `onSend` 响应统一回吐 `x-request-id`（进日志 + 进响应 header，**不进响应体**）。
 *
 * Fastify 在 `onRequest` **之前**已用原始值建好 child logger，故归一后须重绑日志，才能保证
 * 入口 `request.id`、日志字段 `requestId`、响应 header 三处一致。
 */
export function registerRequestId(app: FastifyInstance): void {
  app.addHook('onRequest', (request, reply, done) => {
    const inbound = request.headers[REQUEST_ID_HEADER]
    if (inbound === undefined) {
      // 缺失：`genReqId` 已生成 `randomUUID`
      done()
      return
    }
    const normalized = normalizeInboundRequestId(inbound) ?? randomUUID()
    if (normalized !== request.id) {
      request.id = normalized
      // 从根 logger 重建（而非在原 child 上再 child，避免 JSON 出现重复 `requestId` 键），
      // 效果等同「入站 header 一开始就是干净值」；请求侧与响应侧同步，保证三处一致。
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
