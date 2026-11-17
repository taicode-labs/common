import { SystemError, UserError } from '@taicode/common-base'
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'
import type { ErrorClassifier } from '../../fastify.js'

/**
 * core `response`（设计 §5.1 / §8，错误契约 D7）——**框架内置、锁定、不可替换/修改**。
 *
 * - 成功信封 `{ status: 'SUCCESS', message: 'ok', data }`（由 `preSerialization` 统一包裹）。
 * - 错误信封 `{ status: <错误码字符串>, message, data: null }`。
 * - `setErrorHandler` 固定分支：`UserError`→400 / `SystemError`→500 /
 *   zod→400 / serde→500 / 存储（`stores` 槽位从各单元 `classifyError` 收集的分类器：
 *   `UserError`→400、`SystemError`→500）/ 未知→500；**禁止按 `error.type` 细分**。
 * - `setNotFoundHandler` → 404 + `NOT_IMPLEMENTED`（落 `warn`，文案对齐 expense/notice）。
 * - 错误日志分级：`UserError` / zod → `warn`，其余 → `error`（带 stack）。
 * - **错误只给稳定码**（`status` 放错误码字符串），文案不归框架（由前端 / i18n 决定，§10-6）。
 *
 * 错误类型本身**不在这里定义**：`UserError` / `SystemError` 复用 `@taicode/common-base` 的
 * 单一来源（连 `Symbol.for` 品牌都同名，故 base 抛出的同类错误同样被识别），框架只负责
 * **状态码映射**与响应信封，不重复实现错误类。
 */

/**
 * 固定状态码映射（D7）：`UserError`→400 / `SystemError`→500。
 *
 * 映射写在框架侧而非错误类上（base 的类不带 `status`）。判定一律走 `is()` 品牌守卫，
 * **不用 `instanceof`**——跨包 / 编译后 / 原型链丢失都仍然可靠；**禁止按 `error.type` 细分**。
 */
const USER_ERROR_STATUS = 400
const SYSTEM_ERROR_STATUS = 500

const SUCCESS_STATUS = 'SUCCESS'
const NOT_IMPLEMENTED_STATUS = 'NOT_IMPLEMENTED'
const INVALID_INPUT_STATUS = 'INVALID_INPUT'
const SERIALIZATION_ERROR_STATUS = 'RESPONSE_SERIALIZATION_ERROR'
const UNKNOWN_ERROR_STATUS = 'UNKNOWN_ERROR'

/** 通用兜底文案（仅在 `error.message` 为空时使用） */
const DEFAULT_SYSTEM_MESSAGE = '系统错误'

/** 成功信封的固定 `message`（错误信封的 `message` 是业务文案，不固定） */
const SUCCESS_MESSAGE = 'ok'

/**
 * 响应信封（成功与错误同一形状，只有 `data` 与 `status` 的含义不同）。
 *
 * ## `status` 为什么是字面量 `'SUCCESS'` 而不是 `string`
 *
 * 类型必须**不宽于**运行时 schema，否则它就不是一个可用的类型：
 * 框架的 `responseSchema()` 把成功响应声明为 `z.enum(['SUCCESS'])`（即 `'SUCCESS'`
 * 字面量）。如果这里写 `status: string`，路由 handler 返回 `createSuccessResponse(x)`
 * 就**不满足自己声明的响应 schema**——类型检查要么报错、要么被上游 `as` 掉。
 *
 * 各仓遇到这个矛盾时会自己再写一份「更窄的同名函数」（account 一直有一份），
 * 结果同一个信封在四个仓里有四个实现，而差异只在一个类型宽度上。宽度对齐后
 * 那份副本就没有存在理由了。
 *
 * 错误信封用 {@link createErrorResponse}，它的 `status` 是错误码（`string`）。
 * 两种信封共用一个接口，所以 `ResponseEnvelope.status` 的类型是
 * `'SUCCESS' | string`——对它求值为 `string`，但 `createSuccessResponse` 的返回类型
 * 单独收窄为 {@link SuccessResponse}，路由 handler 拿到的就是字面量。
 */
export interface ResponseEnvelope<T> {
  status: string
  message: string
  data: T
}

/** 成功信封：`status` / `message` 都是固定字面量（与 `responseSchema()` 一致） */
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

/** `resolveMessage` 的错误入参形状（参数签名内联对象类型已按 lint 规则外提） */
interface MessageResolvableError {
  message?: string
}

function resolveMessage(error: MessageResolvableError): string {
  const explicit = typeof error.message === 'string' ? error.message : ''
  return explicit || DEFAULT_SYSTEM_MESSAGE
}

/**
 * 存储错误分类器（单一来源：`types.ts`）。
 *
 * **每个存储声明自己的分类器**（一个存储一个，各管各的错误域）：`store` 层的模块在
 * `defineModule(..., { setup })` 里返回 `classifyError`，内核按模块收集后交给 `core` 串联；
 * 全部不认领时错误落 `UNKNOWN_ERROR` 兜底。
 */
export type { ErrorClassifier }

/** 分类器只允许返回框架错误；运行期再挡一次，避免 JS 调用方绕过类型 */
function isClassifiedError(error: unknown): error is UserError | SystemError {
  return UserError.is(error) || SystemError.is(error)
}

export interface ResponseCoreOptions {
  /** 存储错误分类（`stores` 槽位从各单元的 `classifyError` 收集；缺省 = 不做存储错误分类） */
  classifyStoreError?: ErrorClassifier
}

export function registerResponse(app: FastifyInstance, options: ResponseCoreOptions = {}): void {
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
    // ① UserError → 400
    if (UserError.is(error)) {
      request.log.warn({ err: error }, '[response] user error')
      return reply.code(USER_ERROR_STATUS).send(createErrorResponse(error.type, resolveMessage(error)))
    }

    // ② SystemError → 500
    if (SystemError.is(error)) {
      request.log.error({ err: error }, '[response] system error')
      return reply.code(SYSTEM_ERROR_STATUS).send(createErrorResponse(error.type, resolveMessage(error)))
    }

    // ③ zod 校验失败 → 400
    if (hasZodFastifySchemaValidationErrors(error)) {
      request.log.warn({ err: error }, '[response] zod validation error')
      return reply.code(400).send(createErrorResponse(INVALID_INPUT_STATUS, error.message))
    }

    // ④ 响应序列化失败 → 500
    if (isResponseSerializationError(error)) {
      request.log.error({ err: error }, '[response] response serialization error')
      return reply.code(500).send(createErrorResponse(SERIALIZATION_ERROR_STATUS, error.message))
    }

    // ⑤ 存储错误（各存储注册的分类器依次认领）：分类器只返回 UserError / SystemError
    const storeError: unknown = options.classifyStoreError?.(error)
    if (storeError != null && !isClassifiedError(storeError)) {
      request.log.error(
        { err: error, classified: storeError },
        '[response] store classifier must return UserError / SystemError or null',
      )
    } else if (storeError) {
      // `UserError` / `SystemError` 结构一致，布尔收窄会互相排斥成 `never`，因此只收窄状态码
      const isUserError = UserError.is(storeError)
      request.log[isUserError ? 'warn' : 'error'](
        { err: error },
        isUserError ? '[response] store user error' : '[response] store error',
      )
      return reply
        .code(isUserError ? USER_ERROR_STATUS : SYSTEM_ERROR_STATUS)
        .send(createErrorResponse(storeError.type, resolveMessage(storeError)))
    }

    // ⑥ 未知 → 500
    request.log.error({ err: error }, '[response] unknown error')
    const cause = error as { message?: unknown }
    const message = typeof cause.message === 'string' && cause.message ? cause.message : DEFAULT_SYSTEM_MESSAGE
    return reply.code(500).send(createErrorResponse(UNKNOWN_ERROR_STATUS, message))
  })
}
