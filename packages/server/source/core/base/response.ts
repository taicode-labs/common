import { SystemError, UserError } from '@taicode/common-base'
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod'

import type { ErrorClassifier } from '../types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 响应契约：成功信封 `{ status: 'SUCCESS', message: 'ok', data }`，错误信封
 * `{ status: <错误码>, message, data: null }`。
 *
 * 状态码映射固定：`UserError` → 400 / `SystemError` → 500 / zod → 400 / 序列化 → 500 /
 * 单元分类器 → 500 / 未知 → 500。文案不归框架，只给稳定错误码。
 */

const SUCCESS_STATUS = 'SUCCESS'
const SUCCESS_MESSAGE = 'ok'
const NOT_IMPLEMENTED_STATUS = 'NOT_IMPLEMENTED'
const INVALID_INPUT_STATUS = 'INVALID_INPUT'
const SERIALIZATION_ERROR_STATUS = 'RESPONSE_SERIALIZATION_ERROR'
const UNKNOWN_ERROR_STATUS = 'UNKNOWN_ERROR'
const DEFAULT_SYSTEM_MESSAGE = '系统错误'

export interface ResponseEnvelope<T> {
  status: string
  message: string
  data: T
}

export interface SuccessResponse<T> {
  status: typeof SUCCESS_STATUS
  message: typeof SUCCESS_MESSAGE
  data: T
}

export function createSuccessResponse<T>(data: T): SuccessResponse<T> {
  return { status: SUCCESS_STATUS, message: SUCCESS_MESSAGE, data }
}

export function createErrorResponse(status: string, message: string): ResponseEnvelope<null> {
  return { status, message, data: null }
}

function isEnvelope(payload: unknown): boolean {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as { status?: unknown }).status === 'string' &&
    typeof (payload as { message?: unknown }).message === 'string' &&
    'data' in (payload as Record<string, unknown>)
  )
}

interface MessageResolvableError {
  message?: string
}

function resolveMessage(error: MessageResolvableError): string {
  const explicit = typeof error.message === 'string' ? error.message : ''
  return explicit || DEFAULT_SYSTEM_MESSAGE
}

export interface ResponseOptions {
  /** 单元错误分类（各单元定义里声明的分类器按声明序求值；缺省 = 不做分类） */
  classifyError?: ErrorClassifier
}

export function registerResponse(app: FastifyInstance, options: ResponseOptions = {}): void {
  // 成功信封：统一包裹非信封载荷（错误 / 404 已自带信封，不会被二次包裹）
  app.addHook('preSerialization', (_request, _reply, payload, done) => {
    if (payload === undefined || payload === null || isEnvelope(payload)) {
      done(null, payload)
      return
    }
    done(null, createSuccessResponse(payload))
  })

  app.setNotFoundHandler((request, reply) => {
    request.log.warn({ url: request.url }, '[response] route not found')
    return reply
      .code(404)
      .send(createErrorResponse(NOT_IMPLEMENTED_STATUS, `接口不存在：${request.method} ${request.url}`))
  })

  app.setErrorHandler((error, request, reply) => {
    if (UserError.is(error)) {
      request.log.warn({ err: error }, '[response] user error')
      return reply.code(400).send(createErrorResponse(error.type, resolveMessage(error)))
    }

    if (SystemError.is(error)) {
      request.log.error({ err: error }, '[response] system error')
      return reply.code(500).send(createErrorResponse(error.type, resolveMessage(error)))
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      request.log.warn({ err: error }, '[response] zod validation error')
      return reply.code(400).send(createErrorResponse(INVALID_INPUT_STATUS, error.message))
    }

    if (isResponseSerializationError(error)) {
      request.log.error({ err: error }, '[response] response serialization error')
      return reply.code(500).send(createErrorResponse(SERIALIZATION_ERROR_STATUS, error.message))
    }

    const classified = options.classifyError?.(error)
    if (classified) {
      request.log.error({ err: error }, '[response] classified error')
      return reply.code(500).send(createErrorResponse(classified.type, resolveMessage(classified)))
    }

    request.log.error({ err: error }, '[response] unknown error')
    const cause = error as { message?: unknown }
    const message = typeof cause.message === 'string' && cause.message ? cause.message : DEFAULT_SYSTEM_MESSAGE
    return reply.code(500).send(createErrorResponse(UNKNOWN_ERROR_STATUS, message))
  })
}
