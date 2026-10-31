import cors from '@fastify/cors'

import { readConfigKey } from '../core/boot/context.js'

import type { Middleware, MiddlewareContext, MiddlewareUnit } from '../core/types.js'

/**
 * 标准中间件单元 `cors`（可替换）。
 *
 * **唯一的配置来源是 config 的 `cors` 键**：**每次请求现读**（配置加载后即生效，不得缓存）；
 * **未配置即放行任意源 + 首次请求 warn 一次**（对齐四家现状）。构造期**不读配置**，
 * 故出 spec 路径（配置不可用）不受影响。
 *
 * 因此没有任何 options：允许的源是「输入」，必须由配置给出；`credentials` 是「行为」，
 * 四家一律 `true`，固化为标准行为（与 `auth` 中间件同一取向）。
 */

interface CorsConfig {
  enabled?: boolean
  origins?: string[]
}

export function createCorsMiddleware<C = unknown, S = unknown>(ctx: MiddlewareContext<C, S>): MiddlewareUnit {
  const register: Middleware = async (app) => {
    let warned = false

    // 请求期现读：`cors` 配置变化立即生效；构造期不读
    const resolveOrigins = (): string[] | '*' | undefined => {
      const configured = readConfigKey(ctx.config, 'cors') as CorsConfig | undefined
      return configured?.enabled ? configured.origins : undefined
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
      credentials: true,
    })
  }

  return { name: 'cors', register }
}
