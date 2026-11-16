import { afterEach, describe, expect, it } from 'vitest'

import { defineServer } from '../core/entries.js'
import { routerSchema } from '../core/modules/schema/router-schema.js'
import { createTestServer } from '../core/test-support/test-server.js'

import type { AuthVerifyPayload, AuthVerifyResult } from '../core/modules/auth-provider/index.js'
import type { Assemble, ServerDefinition } from '../core/types.js'

const IDENTITY = { service: 'probe', title: 'Probe', version: '0.0.0' }

const ROUTE_SCHEMA = routerSchema({
  operationId: 'probeGet',
  summary: '探测',
  description: '探测路由',
  tags: ['探测'],
  permissions: [],
})

const ORIGINAL_ENV = { ...process.env }

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

const APP_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=probe'

function useEnv(): void {
  process.env.ENV = 'development'
  process.env.LOG_LEVEL = 'silent'
  process.env.DATABASE_URL = APP_URL
  delete process.env.TEST_DATABASE_URL
}

/** 探针鉴权客户端：`verify` 恒失败（探测「有没有挂鉴权」），权限目录提交空转 */
function createProbeAuthClient(): { verify: (payload: AuthVerifyPayload) => Promise<AuthVerifyResult>; registerPermissionOperations: () => Promise<void> } {
  return {
    verify: async () => {
      throw new Error('探针：未期望真的校验到凭证')
    },
    registerPermissionOperations: async () => {},
  }
}

const probeRoute: Assemble<object, object, object> = (ctx) => {
  ctx.app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
}

function buildServer(overrides: Partial<ServerDefinition<object, object, object, object, object>> = {}, assemble: Assemble<object, object, object> = probeRoute) {
  return defineServer(
    {
      app: IDENTITY,
      stores: () => ({}),
      config: () => ({ server: { cookieNames: ['token'] } }),
      services: () => ({}),
      ...overrides,
    },
    assemble,
  )
}

describe('标准插件预设', () => {
  it('cors 默认安装：按请求现读配置的 cors 键', async () => {
    useEnv()
    const testServer = await createTestServer(
      buildServer({ config: () => ({ cors: { enabled: true, origins: ['https://allowed.example'] } }) }),
    )

    const allowed = await testServer.app.inject({
      method: 'GET',
      url: '/probe',
      headers: { origin: 'https://allowed.example' },
    })
    expect(allowed.headers['access-control-allow-origin']).toBe('https://allowed.example')

    const denied = await testServer.app.inject({
      method: 'GET',
      url: '/probe',
      headers: { origin: 'https://other.example' },
    })
    expect(denied.headers['access-control-allow-origin']).toBeUndefined()

    await testServer.app.close()
  })

  it('services.auth 缺席：不装鉴权（只告警），公开接口照常', async () => {
    useEnv()
    const testServer = await createTestServer(buildServer())

    const response = await testServer.app.inject({ method: 'GET', url: '/probe' })
    expect(response.statusCode).toBe(200)

    await testServer.app.close()
  })

  it('services.auth 存在：鉴权默认生效，无需业务注册任何插件', async () => {
    useEnv()
    const testServer = await createTestServer(buildServer({ services: () => ({ auth: createProbeAuthClient() }) }))

    const response = await testServer.app.inject({ method: 'GET', url: '/probe' })
    expect(response.statusCode).toBe(400)
    expect((response.json() as { status: string }).status).toBe('INVALID_TOKEN')

    await testServer.app.close()
  })

  it('services.auth 形状不对：启动期直接失败，而不是降级成「没装鉴权」', async () => {
    useEnv()
    const server = buildServer({
      // 故意绕过 `AuthGate`：这条用例验证的正是「编译期闸门被绕过时的运行期兜底」
      services: (() => ({ auth: { verify: 'not-a-function' } })) as unknown as () => object,
    })

    await expect(createTestServer(server)).rejects.toThrow(/services\.auth 必须实现 AuthClient/)
  })

  it('rateLimit 默认注册：路由声明 config.rateLimit 即生效', async () => {
    useEnv()
    const testServer = await createTestServer(
      buildServer(
        {},
        (ctx) => {
          ctx.app.get(
            '/probe',
            { schema: ROUTE_SCHEMA, config: { rateLimit: { limit: 1, window: 60, keys: ['ip'] } } },
            async () => ({ ok: true }),
          )
        },
      ),
    )

    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)

    const limited = await testServer.app.inject({ method: 'GET', url: '/probe' })
    expect(limited.statusCode).toBe(400)
    expect((limited.json() as { status: string }).status).toBe('TOO_MANY_REQUESTS')

    await testServer.app.close()
  })

  it('reset() 把框架自有的限流计数归零（状态不在槽位里，也照样回基线）', async () => {
    useEnv()
    const testServer = await createTestServer(
      buildServer(
        {},
        (ctx) => {
          ctx.app.get(
            '/probe',
            { schema: ROUTE_SCHEMA, config: { rateLimit: { limit: 1, window: 60, keys: ['ip'] } } },
            async () => ({ ok: true }),
          )
        },
      ),
    )

    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)
    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(400)

    // 计数器由预设创建、经 `registerFrameworkCleanup()` 登记——`cleanServerUnits` 扫不到它
    await testServer.reset()

    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)

    await testServer.app.close()
  })
})