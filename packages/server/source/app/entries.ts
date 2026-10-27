import { bootServer, BOOT_PHASE_OPENAPI, BOOT_PHASE_START } from './boot.js'
import { loadRuntimeEnvFiles, resolveConfigEnv } from './env.js'
import { LIFECYCLE_DEPENDENCY_INVALID } from './errors.js'

import type { OpenApiDocument, Server, ServerConfig, StartServerOptions } from './types.js'
import type { FastifyInstance } from 'fastify'

/** 品牌字段值（`Server` 的 `__brand`） */
export const SERVER_BRAND = 'taicode.server'

/**
 * `defineServer()`（设计 §3.2）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 启动是另一个函数（`startServer`）的事——同一份定义可同时喂给「启动」与「出 spec」
 * （`generateOpenApi`）。这也是 `mode` 消失的原因：跳过集由两个入口各自内部固定。
 */
export function defineServer<Database, Services, Config>(
  config: ServerConfig<Database, Services, Config>,
): Server<Database, Services, Config> {
  const server: Server<Database, Services, Config> = {
    ...config,
    __brand: SERVER_BRAND,
  }
  return server
}

/** 供内部/调试使用：判断是否为 `defineServer()` 产物 */
export function isServer(value: unknown): value is Server<unknown, unknown, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { __brand?: unknown }).__brand === SERVER_BRAND
  )
}

/**
 * `startServer()`（设计 §3.2）——真正跑起来：建连接、装装配、listen、装信号。
 *
 * - 最早阶段**固定加载 env**（`.env.dev < .env < .env.local`；`ENV=test` 追加 `.env.test.local`）。
 * - 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象（设计 §8「返回值」红线）。
 * - `listen` / `runWorkers` 默认 `NODE_ENV !== 'test'`（测试不监听、不起后台 worker）。
 */
export async function startServer<Database, Services, Config>(server: Server<Database, Services, Config>, options: StartServerOptions = {}): Promise<FastifyInstance> {
  const env = loadRuntimeEnvFiles()
  const isTest = process.env.NODE_ENV === 'test'

  const booted = await bootServer({
    server,
    env,
    phase: BOOT_PHASE_START,
    listen: options.listen ?? !isTest,
    runWorkers: options.runWorkers ?? !isTest,
    shutdown: options.shutdown,
  })

  return booted.app
}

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

export { LIFECYCLE_DEPENDENCY_INVALID }
