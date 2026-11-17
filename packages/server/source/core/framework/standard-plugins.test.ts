import { defineApp } from '@taicode/common-base/app'
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'

import { routerSchema } from '../modules/schema/router-schema.js'
import { defineModule, serverLayers } from '../runtime/layers.js'
import { startServer } from '../start-server.js'
import { createConfigModule } from './config.js'
import { createCoreModule } from './core.js'
import { createEnvModule } from './env.js'
import { createFastifyModule } from './fastify.js'
import { createStandardPluginsModule } from './standard-plugins.js'

import type { AppInstance } from '../fastify.js'
import type { ServerIdentity } from '../identity.js'
import type { AuthClient } from '../modules/auth-provider/index.js'

const IDENTITY: ServerIdentity = {
  title: '测试服务',
  service: 'test-service',
  version: '9.9.9',
}

function createEnv() {
  return createEnvModule({ ENV: 'test', API_PORT: '', LOG_LEVEL: 'silent', DATABASE_URL: '' })
}

function createGraph(auth?: ReturnType<typeof createAuthModule>) {
  const env = createEnv()
  const config = createConfigModule({ env, refreshIntervalMs: 0, load: async () => ({}) })
  const fastify = createFastifyModule(env)
  const core = createCoreModule({ fastify, env, config })
  const standardPlugins = createStandardPluginsModule({ http: core, config, auth })
  return { env, config, fastify, core, standardPlugins }
}

/** auth 模块（`service` 层，无依赖）：值形状由测试决定，非法值由调用处强转 */
function createAuthModule(value: AuthClient) {
  return defineModule('service', {
    name: 'auth',
    dependencies: [],
    setup: () => ({ value }),
  })
}

describe('createStandardPluginsModule', () => {
  it('缺 auth 模块时告警并跳过（装配照常完成）', async () => {
    const { standardPlugins } = createGraph()

    const app = Fastify() as unknown as AppInstance
    const warnings: string[] = []

    // 直接调 setup：只有这样才能观察到「绑定 pino 之前」的装配期告警
    const instance = await standardPlugins.setup({
      deps: {
        core: { fastify: app },
        config: {},
        // 私有 service 模块的产物：直接调 setup 时由测试补齐
        rateLimit: { check: async () => undefined, clean: async () => undefined, dispose: async () => undefined },
      } as never,
      log: {
        debug: () => undefined,
        info: () => undefined,
        // 框架里的单参 warn 调用把文案放在第一个参数
        warn: (fields: unknown, message?: string) => warnings.push(typeof fields === 'string' ? fields : (message ?? '')),
        error: () => undefined,
      },
      identity: IDENTITY,
    })

    try {
      expect(warnings.some((message) => /未提供 auth 模块/.test(message))).toBe(true)
      expect(instance.value.fastify).toBe(app)
    } finally {
      await instance.dispose?.()
      await app.close()
    }
  })

  it('auth 模块值不是 AuthClient 时抛 SystemError（装配错误不降级）', async () => {
    const auth = createAuthModule({ verify: 'not-a-function' } as unknown as AuthClient)
    const { standardPlugins } = createGraph(auth)
    const app = defineApp(serverLayers, [standardPlugins])

    await expect(startServer(app, { identity: IDENTITY, listen: false })).rejects.toThrow(/必须实现 AuthClient/)
  })

  it('auth 模块缺少 registerPermissionOperations 时抛 SystemError', async () => {
    const auth = createAuthModule({ verify: async () => ({ user: undefined }) } as unknown as AuthClient)
    const { standardPlugins } = createGraph(auth)
    const app = defineApp(serverLayers, [standardPlugins])

    await expect(startServer(app, { identity: IDENTITY, listen: false })).rejects.toThrow(/缺少 registerPermissionOperations/)
  })

  it('auth 模块合法时安装鉴权：无凭证访问需要登录的路由被拒', async () => {
    const client: AuthClient = {
      verify: async () => ({ user: { id: 'u1' }, token: 'token' }),
      registerPermissionOperations: async () => undefined,
    }
    const auth = createAuthModule(client)
    const { standardPlugins } = createGraph(auth)

    const routes = defineModule('fastify:router', {
      name: 'protectedRoutes',
      dependencies: [standardPlugins],
      setup: ({ deps }) => {
        deps.standardPlugins.fastify.get(
          '/protected',
          {
            schema: routerSchema({
              operationId: 'getProtected',
              summary: '需要登录',
              description: '测试鉴权插件确实被安装',
              tags: ['测试'],
              permissions: [],
            }),
          },
          async () => ({ ok: true }),
        )
        return { value: { fastify: deps.standardPlugins.fastify } }
      },
    })

    const app = defineApp(serverLayers, [routes])
    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    try {
      const anonymous = await handle.values.fastify.inject({ method: 'GET', url: '/protected' })
      expect(anonymous.statusCode).toBe(400)
      expect(anonymous.json()).toMatchObject({ status: 'INVALID_TOKEN' })

      const authenticated = await handle.values.fastify.inject({
        method: 'GET',
        url: '/protected',
        headers: { authorization: 'Bearer token' },
      })
      expect(authenticated.statusCode).toBe(200)
    } finally {
      await handle.close()
    }
  })

  it('rateLimit 计数归模块生命周期：clean() 归零后请求重新放行', async () => {
    const { standardPlugins } = createGraph()

    const routes = defineModule('fastify:router', {
      name: 'limitedRoutes',
      dependencies: [standardPlugins],
      setup: ({ deps }) => {
        deps.standardPlugins.fastify.get(
          '/limited',
          {
            config: { rateLimit: { limit: 1, window: 60 } },
            schema: routerSchema({
              operationId: 'getLimited',
              summary: '有限流',
              description: '测试限流计数归零',
              tags: ['测试'],
              permissions: [],
            }),
          },
          async () => ({ ok: true }),
        )
        return { value: { fastify: deps.standardPlugins.fastify } }
      },
    })

    const app = defineApp(serverLayers, [routes])
    const handle = await startServer(app, { identity: IDENTITY, listen: false })

    try {
      expect((await handle.values.fastify.inject({ method: 'GET', url: '/limited' })).statusCode).toBe(200)
      const blocked = await handle.values.fastify.inject({ method: 'GET', url: '/limited' })
      expect(blocked.statusCode).toBe(400)
      expect(blocked.json()).toMatchObject({ status: 'TOO_MANY_REQUESTS' })

      await handle.clean()

      expect((await handle.values.fastify.inject({ method: 'GET', url: '/limited' })).statusCode).toBe(200)
    } finally {
      await handle.close()
    }
  })
})
