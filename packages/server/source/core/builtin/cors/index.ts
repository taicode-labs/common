import cors from '@fastify/cors'

import type { LoggerLike } from '../../design/unit/types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 标准 CORS（设计 §5.1）——**唯一的配置来源是 config 的 `cors` 键**。
 *
 * **每次请求现读**（配置加载后即生效，不得缓存）；未配置即放行任意源 + 首次请求 warn 一次。
 * 构造期**不读配置**，所以出 spec 路径（不跑 config）不受影响。`credentials` 固定 `true`。
 */

/** CORS 的配置面：`cors` 键是唯一来源（没有注册参数） */
export interface CorsConfig {
  /** 是否启用白名单；未启用 / 未配置 = 放行任意来源 */
  enabled?: boolean
  /** 允许的来源列表；`'*'` 与未配置同义 */
  origins?: string[] | '*'
}

export interface CorsOptions {
  log: LoggerLike
  /** 请求期惰性读取 `cors` 配置（配置刷新后立即生效） */
  readCorsConfig: () => CorsConfig | undefined
}

export async function registerCors(app: FastifyInstance, options: CorsOptions): Promise<void> {
  let warned = false

  const resolveOrigins = (): string[] | '*' | undefined => {
    const configured = options.readCorsConfig()
    return configured?.enabled ? configured.origins : undefined
  }

  await app.register(cors, {
    origin: (origin, callback) => {
      const origins = resolveOrigins()
      if (origins === undefined || origins === '*') {
        if (!warned) {
          warned = true
          options.log.warn({ stage: 'cors' }, '[cors] origins 未配置：放行任意来源')
        }
        callback(null, true)
        return
      }
      callback(null, origins.includes(origin ?? ''))
    },
    credentials: true,
  })
}
