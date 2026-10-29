import cors from '@fastify/cors'

import { readConfigKey } from '../boot/context.js'

import type { MiddlewareContext, MiddlewareUnit } from '../types.js'

/**
 * 标准中间件单元 `cors`（可替换）。
 *
 * 不传 `origins` → **每次请求现读**配置的 `cors` 键（配置加载后即生效，不得缓存）；
 * **未配置即放行任意源 + 首次请求 warn 一次**（对齐四家现状）。构造期**不读配置**，
 * 故出 spec 路径（配置不可用）不受影响。
 */

export interface CorsMiddlewareOptions {
  origins?: string[] | '*'
  credentials?: boolean
}

interface CorsConfig {
  enabled?: boolean
  origins?: string[]
}

export function createCorsMiddleware<C = unknown, S = unknown>(ctx: MiddlewareContext<C, S>, options: CorsMiddlewareOptions = {}): MiddlewareUnit {
  return {
    name: 'cors',
    register: async (app) => {
      let warned = false

      // 请求期现读：`cors` 配置变化立即生效；构造期不读
      const resolveOrigins = (): string[] | '*' | undefined => {
        const configured = readConfigKey(ctx.config, 'cors') as CorsConfig | undefined
        return options.origins ?? (configured?.enabled ? configured.origins : undefined)
      }

      await app.register(cors, {
        origin: (origin, callback) => {
          const origins = resolveOrigins()
          if (origins === undefined || origins === '*') {
            if (!warned) {
              warned = true
              ctx.log.warn({}, '[middleware] cors origins not configured; allowing any origin')
            }
            callback(null, true)
            return
          }
          callback(null, origins.includes(origin ?? ''))
        },
        credentials: options.credentials ?? true,
      })
    },
  }
}
