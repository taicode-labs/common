import { bootServer, BOOT_PHASE_OPENAPI } from './boot.js'
import { resolveConfigEnv } from './env.js'

import type { OpenApiDocument, Server } from './types.js'
import type { FastifyInstance } from 'fastify'

/**
 * `generateOpenApi()`（设计 §3.2）——只出 spec，跑到能拿到 schema 就停。
 *
 * **红线**（设计 §3.2 / §8）：全程**不得要求配置有效** —— 不 `await loadConfig()`、不要求
 * `DATABASE_URL` / `REDIS_URL` 有效；结构性保证见规则 A（惰性包装）/ B（工厂期不连库）。
 */
export async function generateOpenApi<Database, Services, Config>(
  server: Server<Database, Services, Config>,
): Promise<OpenApiDocument> {
  // 不加载 .env 文件、不读配置（设计 §3.2 规则 A/B）
  const env = resolveConfigEnv()

  const booted = await bootServer({
    server,
    env,
    phase: BOOT_PHASE_OPENAPI,
    listen: false,
    runWorkers: false,
  })

  const app = booted.app as FastifyInstance & { swagger?: () => OpenApiDocument }
  if (typeof app.swagger !== 'function') {
    throw new Error('[generateOpenApi] @fastify/swagger is not registered')
  }

  return app.swagger() as unknown as OpenApiDocument
}
