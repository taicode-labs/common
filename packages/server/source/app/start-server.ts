import { bootServer, BOOT_PHASE_START } from './boot.js'
import { loadRuntimeEnvFiles } from './env.js'

import type { Server, StartServerOptions } from './types.js'
import type { FastifyInstance } from 'fastify'

/**
 * `startServer()`（设计 §3.2）——真正跑起来：建连接、装装配、listen、装信号。
 *
 * - 最早阶段**固定加载 env**（`.env.dev < .env < .env.local`；`ENV=test` 追加 `.env.test.local`）。
 * - 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象（设计 §8「返回值」红线）。
 * - `listen` / `runWorkers` 默认 `NODE_ENV !== 'test'`（测试不监听、不起后台 worker）。
 */
export async function startServer<Database, Services, Config>(
  server: Server<Database, Services, Config>,
  options: StartServerOptions = {},
): Promise<FastifyInstance> {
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
