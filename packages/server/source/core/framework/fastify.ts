import Fastify from 'fastify'

import { createLoggerOptions } from '../modules/logging/index.js'
import { createRequestIdOptions } from '../modules/request-id/index.js'
import { defineModule } from '../runtime/layers.js'

import type { AppInstance } from '../fastify.js'
import type { EnvModule } from './env.js'

/**
 * `fastify` 模块：创建宿主实例，**不注册任何东西**。
 *
 * 总是建 pino logger（级别取 `LOG_LEVEL`，默认 `info`） + 内置 `requestId`（入站
 * `x-request-id` 复用 / `randomUUID`，日志字段 `requestId`）。`trustProxy: true` 与既往一致。
 * 插件与路由分别由 `fastify:plugin` / `fastify:router` 层的模块装上去。
 *
 * 实例的释放归模块生命周期：`dispose` → `fastify.close()`。
 */
export function createFastifyModule<Env = object>(env: EnvModule<Env>) {
  return defineModule('fastify', {
    name: 'fastify',
    dependencies: [env],
    setup: ({ deps }) => {
      const app = Fastify({
        trustProxy: true,
        logger: createLoggerOptions(deps.env),
        ...createRequestIdOptions(),
      }) as unknown as AppInstance

      return {
        value: app,
        dispose: async () => {
          await app.close()
        },
      }
    },
  })
}

export type FastifyModule<Env = object> = ReturnType<typeof createFastifyModule<Env>>
