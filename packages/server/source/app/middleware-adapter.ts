import { createServiceContext } from './context.js'
import { MIDDLEWARES_STAGE, middlewareUnitName } from './lifecycle.js'
import { readAdapter } from './middleware/internal.js'

import type { MiddlewareUnit, NextFunction, ReplyView, RequestView, ServiceContext } from './types.js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 → 框架钩子的适配层（设计 §4.2）。
 *
 * 内置单元（自带框架适配器）走 `adapter.register`；其余标准单元统一挂 `preValidation`。
 * 适配器本身**不进公共契约**（§10-8 ②）。
 */

/** 标准单元（无框架适配器）→ `preValidation` 钩子（设计 §4.2 适配） */
function createStandardUnitHook<Database, Config>(unit: MiddlewareUnit<Database, Config>, ctx: ServiceContext<Database, Config>) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    let nextCalled = false
    let releaseNext: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      releaseNext = resolve
    })

    const next: NextFunction = () => {
      nextCalled = true
      releaseNext?.()
      return Promise.resolve()
    }

    const input = {
      request: createRequestView(request),
      reply: createReplyView(reply),
      ctx: ctx as unknown as ReturnType<typeof createServiceContext> & never,
    }

    await unit.handle(input as never, next)

    if (nextCalled) {
      await gate
      return undefined
    }
    // handle 返回而不调用 next → 终止链（由框架收尾响应）
    return reply
  }
}

function createRequestView(request: FastifyRequest): RequestView {
  return {
    method: request.method,
    url: request.url,
    headers: request.headers,
    requestId: request.id,
    get user() {
      return request.user
    },
    set user(value: unknown) {
      request.user = value
    },
    get token() {
      return request.token
    },
    set token(value: unknown) {
      request.token = value
    },
  }
}

function createReplyView(reply: FastifyReply): ReplyView {
  const view: ReplyView = {
    header: (name, value) => {
      reply.header(name, value)
    },
    status: (code) => {
      reply.status(code)
      return view
    },
    send: (body) => {
      reply.send(body)
    },
  }
  return view
}

/** 注册中间件：内置单元走框架适配，自定义标准单元走 `preValidation`（设计 §4.2） */
export async function registerMiddlewares<Database, Config>(app: FastifyInstance, middlewares: readonly MiddlewareUnit<Database, Config>[], ctx: ServiceContext<Database, Config>): Promise<void> {
  for (const [index, unit] of middlewares.entries()) {
    const adapter = readAdapter<Database, Config>(unit)
    if (adapter) {
      await adapter.register(app, ctx)
    } else {
      app.addHook('preValidation', createStandardUnitHook(unit, ctx))
    }
    // 逐单元注册日志（设计 §4.2 / §7.1）：字段全拼（D5）；有效名字退路 `<service>:middleware[index]`
    ctx.log.debug(
      { service: ctx.service, unit: middlewareUnitName(ctx.service, unit, index), stage: MIDDLEWARES_STAGE },
      '[middleware] registered',
    )
  }
}
