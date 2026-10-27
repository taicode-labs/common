import { createContext } from '../../context/index.js'

import { attachAdapter } from './internal.js'

import type { MiddlewareUnit } from '../types.js'

/**
 * 标准中间件单元 `context`（设计 §5.2，可替换）。
 *
 * `decorateRequest(decorateAs, ...)`（默认 `'ctx'`），消费既有 `context/createContext`。
 * 框架适配方式 = `decorateRequest` + `onRequest` 钩子（装饰必须在 `ready()` 之前注册）。
 */

export interface ContextMiddlewareOptions {
  /** 默认 `'ctx'` */
  decorateAs?: string
}

export function createContextMiddleware<Database = unknown, Config = unknown>(
  options: ContextMiddlewareOptions = {},
): MiddlewareUnit<Database, Config> {
  const decorateAs = options.decorateAs ?? 'ctx'

  const unit: MiddlewareUnit<Database, Config> = {
    name: 'context',
    handle: (_input, next) => next(),
  }

  return attachAdapter(unit, {
    register: (app) => {
      app.decorateRequest(decorateAs, null)
      app.addHook('onRequest', (request, _reply, done) => {
        ;(request as unknown as Record<string, unknown>)[decorateAs] = createContext(request)
        done()
      })
    },
  })
}
