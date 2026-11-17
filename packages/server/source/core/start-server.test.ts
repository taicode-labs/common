import { SystemError } from '@taicode/common-base'
import { defineApp } from '@taicode/common-base/app'
import { describe, expect, it } from 'vitest'

import { createConfigModule } from './framework/config.js'
import { createCoreModule } from './framework/core.js'
import { createEnvModule } from './framework/env.js'
import { createFastifyModule } from './framework/fastify.js'
import { createSystemRoutesModule } from './framework/system-routes.js'
import { routerSchema } from './modules/schema/router-schema.js'
import { defineModule, serverLayers } from './runtime/layers.js'
import { startServer } from './start-server.js'

import type { ServerIdentity } from './identity.js'

const IDENTITY: ServerIdentity = {
  title: '测试服务',
  service: 'test-service',
  version: '9.9.9',
}

/** env 模块的值：`LOG_LEVEL: 'silent'` 让测试输出里只剩断言失败信息 */
function createEnv() {
  return createEnvModule({ ENV: 'test', API_PORT: '', LOG_LEVEL: 'silent', DATABASE_URL: '' })
}

/**
 * 最小装配：`env → config → fastify → core → systemRoutes`。
 *
 * 根只有 `systemRoutes`：其余模块全靠 `dependencies` 的依赖闭包被收进来——这正是
 * `defineApp` 与本测试要证明的行为。
 */
function createGraph() {
  const env = createEnv()
  const config = createConfigModule({
    env,
    load: async () => ({ server: { url: 'https://example.test', cookieNames: ['token'] } }),
  })
  const fastify = createFastifyModule(env)
  const core = createCoreModule({ fastify, env, config })
  const systemRoutes = createSystemRoutesModule({ http: core, config })

  return { env, config, fastify, core, systemRoutes }
}

describe('startServer', () => {
  it('只传根模块即可跑起来：GET /health 返回成功信封', async () => {
    const { systemRoutes } = createGraph()
    const app = defineApp(serverLayers, [systemRoutes])

    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    try {
      const response = await handle.values.fastify.inject({ method: 'GET', url: '/health' })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { healthy: true } })
    } finally {
      await handle.close()
    }
  })

  it('缺 schema 元数据的路由在注册期失败（守卫不被绕过）', async () => {
    const { core } = createGraph()

    const badRoutes = defineModule('fastify:router', {
      name: 'badRoutes',
      dependencies: [core],
      setup: ({ deps }) => {
        // 故意不声明 routerSchema：必须在这里就失败，而不是留到线上「权限系统里没有这条操作」
        deps.core.fastify.get('/bad', async () => ({ ok: true }))
        return { value: { fastify: deps.core.fastify } }
      },
    })

    const app = defineApp(serverLayers, [badRoutes])

    await expect(startServer(app, { identity: IDENTITY, listen: false })).rejects.toThrow(/缺少 schema\.operationId/)
  })

  it('模块声明的 classifyError 被响应层使用（存储错误 → 稳定错误码）', async () => {
    const { env, core } = createGraph()

    const store = defineModule('store', {
      name: 'demoStore',
      dependencies: [env],
      setup: () => ({
        value: {
          fail(): never {
            throw Object.assign(new Error('connection refused'), { code: 'DB_DOWN' })
          },
        },
        classifyError: (error: unknown) =>
          (error as { code?: string }).code === 'DB_DOWN'
            ? new SystemError('EXTERNAL_SERVICE_ERROR', { cause: error })
            : null,
      }),
    })

    const service = defineModule('service', {
      name: 'demoService',
      dependencies: [store],
      setup: ({ deps }) => ({ value: deps.demoStore }),
    })

    const boomRoutes = defineModule('fastify:router', {
      name: 'boomRoutes',
      dependencies: [core, service],
      setup: ({ deps }) => {
        deps.core.fastify.get(
          '/boom',
          {
            schema: routerSchema({
              operationId: 'boom',
              summary: '触发存储错误',
              description: '测试分类器被响应层使用',
              tags: ['测试'],
              permissions: [],
            }),
          },
          async () => deps.demoService.fail(),
        )
        return { value: { fastify: deps.core.fastify } }
      },
    })

    // config 被 core 依赖；boomRoutes 只依赖 core / service，需显式作为根才能进入闭包
    const app = defineApp(serverLayers, [boomRoutes])
    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    try {
      const response = await handle.values.fastify.inject({ method: 'GET', url: '/boom' })

      expect(response.statusCode).toBe(500)
      expect(response.json()).toMatchObject({ status: 'EXTERNAL_SERVICE_ERROR', data: null })
    } finally {
      await handle.close()
    }
  })

  it('identity 输入进入 / 与 /system/info', async () => {
    const { systemRoutes } = createGraph()
    const app = defineApp(serverLayers, [systemRoutes])
    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    try {
      const root = await handle.values.fastify.inject({ method: 'GET', url: '/' })
      expect(root.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: IDENTITY.service })

      const info = await handle.values.fastify.inject({ method: 'POST', url: '/system/info' })
      const payload = info.json() as {
        data: { version: { app: string; name: string; title: string }; runtime: { cookieNames: string[] } }
      }

      expect(payload.data.version).toMatchObject({
        app: IDENTITY.version,
        name: IDENTITY.service,
        title: IDENTITY.title,
      })
      // cookie 名来自 config 活视图（请求期现读）
      expect(payload.data.runtime.cookieNames).toEqual(['token'])
    } finally {
      await handle.close()
    }
  })

  it('共享依赖只初始化一次（config 同时被 core 与 systemRoutes 依赖）', async () => {
    let loads = 0
    const env = createEnv()
    const config = createConfigModule({
      env,
      load: async () => {
        loads += 1
        return { server: { cookieNames: [] } }
      },
    })
    const fastify = createFastifyModule(env)
    const core = createCoreModule({ fastify, env, config })
    const systemRoutes = createSystemRoutesModule({ http: core, config })

    const app = defineApp(serverLayers, [systemRoutes])
    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    try {
      expect(loads).toBe(1)
    } finally {
      await handle.close()
    }
  })
})

describe('startServer 的关闭语义', () => {
  it('close() 可重复调用，且会释放 fastify 实例', async () => {
    const { systemRoutes } = createGraph()
    const app = defineApp(serverLayers, [systemRoutes])
    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    await handle.close()
    await expect(handle.close()).resolves.toBeUndefined()

    // fastify 已关闭：再 inject 会抛「server is closed」
    await expect(handle.values.fastify.inject({ method: 'GET', url: '/health' })).rejects.toThrow(/closed/i)
  })
})
