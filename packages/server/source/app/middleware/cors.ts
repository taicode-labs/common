import cors from '@fastify/cors'

import { attachAdapter } from './internal.js'

import type { MiddlewareUnit } from '../types.js'

/**
 * 标准中间件单元 `cors`（设计 §5.2，可替换）。
 *
 * 不传 `origins` → 读 `config.cors`；**未配置即放行任意源 + 启动 warn 一次**（对齐四家现状）。
 * 框架适配方式 = 注册 `@fastify/cors` 插件（preflight 需要全局 `onRequest` 钩子）。
 */

export interface CorsMiddlewareOptions {
  origins?: string[] | '*'
  credentials?: boolean
}

interface CorsReadableConfig {
  cors?: {
    enabled?: boolean
    origins?: string[]
  }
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
      const configured = (ctx.config as CorsReadableConfig | undefined)?.cors
      const origins = options.origins ?? (configured?.enabled ? configured.origins : undefined)

      if (origins === undefined || origins === '*') {
        app.log.warn({ service: ctx.service }, '[middleware] cors origins not configured; allowing any origin')
      }

      await app.register(cors, {
        origin: origins === undefined || origins === '*' ? true : origins,
        credentials: options.credentials ?? true,
      })
    },
  })
}
