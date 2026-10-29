import { createContext } from '../../context/index.js'

import type { MiddlewareUnit } from '../types.js'

/**
 * 标准中间件单元 `context`（可替换）。
 *
 * `decorateRequest(decorateAs, ...)`（默认 `'ctx'`），消费既有 `context/createContext`。
 * 装饰必须在 `ready()` 之前注册（`register` 期完成）。
 */

export interface ContextMiddlewareOptions {
  /** 默认 `'ctx'` */
  decorateAs?: string
}

export function createContextMiddleware(options: ContextMiddlewareOptions = {}): MiddlewareUnit {
  const decorateAs = options.decorateAs ?? 'ctx'

  return {
    name: 'context',
    register: (app) => {
      app.decorateRequest(decorateAs, null)
      app.addHook('onRequest', (request, _reply, done) => {
        ;(request as unknown as Record<string, unknown>)[decorateAs] = createContext(request)
        done()
      })
    },
  }
}
