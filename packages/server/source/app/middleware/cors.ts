import cors from '@fastify/cors'

import { attachAdapter, readConfigValue } from './internal.js'

import type { MiddlewareUnit } from '../types.js'

/**
 * 标准中间件单元 `cors`（设计 §5.2，可替换）。
 *
 * 不传 `origins` → **每次请求现读** `ctx.readConfig('cors')`（配置刷新后立即生效，不得缓存）；
 * **未配置即放行任意源 + 首次请求 warn 一次**（对齐四家现状）。构造期**不读配置**（规则 B），
 * 故出 spec 路径（配置尚未就绪）不受影响。框架适配方式 = 注册 `@fastify/cors` 插件
 * （preflight 需要全局 `onRequest` 钩子）。
 */

export interface CorsMiddlewareOptions {
  origins?: string[] | '*'
  credentials?: boolean
}

interface CorsConfig {
  enabled?: boolean
  origins?: string[]
}

export function createCorsMiddleware<Database = unknown, Config = unknown>(
  options: CorsMiddlewareOptions = {},
): MiddlewareUnit<Database, Config> {
  const unit: MiddlewareUnit<Database, Config> = {
    name: 'cors',
    handle: (_input, next) => next(),
  }

  return attachAdapter(unit, {
    register: async (app, ctx) => {
      let warned = false

      // 请求期现读：`cors` 配置变化立即生效；构造期不读（规则 B / spec 路径安全）
      const resolveOrigins = (): string[] | '*' | undefined => {
        const configured = readConfigValue(ctx, 'cors') as CorsConfig | undefined
        return options.origins ?? (configured?.enabled ? configured.origins : undefined)
      }

      await app.register(cors, {
        origin: (origin, callback) => {
          const origins = resolveOrigins()
          if (origins === undefined || origins === '*') {
            if (!warned) {
              warned = true
              app.log.warn(
                { service: ctx.service },
                '[middleware] cors origins not configured; allowing any origin',
              )
            }
            callback(null, true)
            return
          }
          callback(null, origins.includes(origin ?? ''))
        },
        credentials: options.credentials ?? true,
      })
    },
  })
}
