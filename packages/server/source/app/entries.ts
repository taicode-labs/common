import { bootServer, BOOT_PHASE_OPENAPI, BOOT_PHASE_START } from './boot/boot.js'
import { loadRuntimeEnvFiles, resolveConfigEnv } from './env.js'
import { SERVER_BRAND } from './types.js'

import type { OpenApiDocument, Server, ServerConfig, StartServerOptions } from './types.js'
import type { FastifyInstance } from 'fastify'

export { SERVER_BRAND } from './types.js'

/**
 * `defineServer()`（N1 §1）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 启动是另一个函数（`startServer`）的事——同一份定义可同时喂给「启动」与「出 spec」
 * （`generateOpenApi`）。调用方**不写泛型**：`R` / `C` / `S` 全部从工厂返回类型推导。
 */
export function defineServer<R, C, S>(config: ServerConfig<R, C, S>): Server<R, C, S> {
  const server: Server<R, C, S> = {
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
 * `startServer()`——真正跑起来：构造资源、加载配置、建服务、装中间件、注册路由、listen、装信号。
 *
 * - 最早阶段**固定加载 env**（`.env.dev < .env < .env.local`；`ENV=test` 追加 `.env.test.local`）。
 * - 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象。
 * - `listen` 默认 `NODE_ENV !== 'test'`（测试不监听）。
 * - 硬性要求 `Server`（品牌）产物：传裸 `ServerConfig` 是编译错误。
 */
export async function startServer<R, C, S>(server: Server<R, C, S>, options: StartServerOptions<R, C, S> = {}): Promise<FastifyInstance> {
  const env = loadRuntimeEnvFiles()
  const isTest = process.env.NODE_ENV === 'test'

  const booted = await bootServer({
    server,
    env,
    phase: BOOT_PHASE_START,
    listen: options.listen ?? !isTest,
    shutdown: options.shutdown,
  })

  return booted.app
}

/**
 * `generateOpenApi()`——只出 spec，跑到能拿到 schema 就停。
 *
 * **红线**：全程**不得要求配置有效** —— 不跑 `config` 槽位、不要求 `DATABASE_URL` / `REDIS_URL`
 * 有效；`resources`（只构造不建连）/ `services` / 中间件注册 / 路由注册照常执行。
 *
 * 出 spec 路径**不关闭服务**，因此也不会 flush 任何阶段的 `disposer`。
 */
export async function generateOpenApi<R, C, S>(server: Server<R, C, S>): Promise<OpenApiDocument> {
  // 不加载 .env 文件、不读配置
  const env = resolveConfigEnv()

  const booted = await bootServer({
    server,
    env,
    phase: BOOT_PHASE_OPENAPI,
    listen: false,
  })

  const app = booted.app as FastifyInstance & { swagger?: () => OpenApiDocument }
  if (typeof app.swagger !== 'function') {
    throw new Error('[generateOpenApi] @fastify/swagger is not registered')
  }

  return app.swagger() as unknown as OpenApiDocument
}
