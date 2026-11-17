import type { LoggerLike } from '../../logger.js'
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from 'fastify'

/**
 * core `context`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * 两部分：
 * 1. `RequestContext` / `createContext`：请求级上下文的形状与构造；
 * 2. `registerRequestContext`：把上下文装配到 `request.ctx`（`decorateRequest` + `onRequest`）。
 *
 * `request.ctx` 是 `type-augment` 对外承诺的类型契约，装配必须由框架保证——不能交由
 * 各仓决定「装不装 / 装成什么名字」，否则类型存在而运行时缺失。装饰名固定 `ctx`，无选项。
 */

export interface RequestContext {
  /**
   * 只声明**真正用到的日志能力**（`LoggerLike`），不是 `FastifyBaseLogger`。
   *
   * 声明成完整的 `FastifyBaseLogger` 会让框架自己的 `ctx.log`（类型是
   * `LoggerLike`）无法直接填进 `RequestContext`，下游也因此只能自建一份收窄过的
   * 同形状类型——同一个概念两处声明，差别只在一处写得宽。
   *
   * 收窄之后：
   * - Fastify 的 `request.log`（真 pino）结构上满足，生产侧零改动；
   * - 框架的 `ctx.log` 结构上也满足，任何跨层传递都不再需要强转；
   * - 测试可以直接传一个四方法的普通对象。
   */
  log: LoggerLike
}

const fallbackLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => fallbackLogger,
  level: 'info',
  silent: () => {},
} as unknown as FastifyBaseLogger

export function createContext(request: FastifyRequest): RequestContext {
  return { log: request.log || fallbackLogger }
}

/** 装配 `request.ctx`（框架固定，先于任何路由 / 业务中间件注册） */
export function registerRequestContext(app: FastifyInstance): void {
  // 先声明属性（保持 hidden class 稳定），再在 `onRequest` 逐个请求写入
  app.decorateRequest('ctx', null as unknown as RequestContext)
  app.addHook('onRequest', (request, _reply, done) => {
    request.ctx = createContext(request)
    done()
  })
}
