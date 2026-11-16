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
  it('cors 默认安装且零配置：任意来源都放行，无需 config 提供 cors 键', async () => {
    useEnv()
    const testServer = await createTestServer(buildServer())

    for (const origin of ['https://a.example', 'https://b.example:8443', 'http://localhost:5173']) {
      const response = await testServer.app.inject({ method: 'GET', url: '/probe', headers: { origin } })
      // `origin: true` 是回显请求来源，而不是返回 `*`——带 `credentials` 的响应不允许 `*`
      expect(response.headers['access-control-allow-origin']).toBe(origin)
      expect(response.headers['access-control-allow-credentials']).toBe('true')
    }

    await testServer.app.close()
  })

  it('cors 不看配置：config 里写了 cors 键也不改变行为', async () => {
    useEnv()
    const testServer = await createTestServer(
      // 历史配置键：现在没有意义，写错了也不该影响放行
      buildServer({ config: () => ({ cors: { enabled: true, origins: ['https://allowed.example'] } }) }),
    )

    const response = await testServer.app.inject({
      method: 'GET',
      url: '/probe',
      headers: { origin: 'https://other.example' },
    })
    expect(response.headers['access-control-allow-origin']).toBe('https://other.example')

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

  it('rateLimit 全局默认规则：config 的 rateLimit 键对未声明的路由生效', async () => {
    useEnv()
    const testServer = await createTestServer(buildServer({ config: () => ({ rateLimit: { limit: 1, window: 60 } }) }))

    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)

    const limited = await testServer.app.inject({ method: 'GET', url: '/probe' })
    expect(limited.statusCode).toBe(400)
    expect((limited.json() as { status: string }).status).toBe('TOO_MANY_REQUESTS')

    await testServer.app.close()
  })

  it('rateLimit 全局默认规则：只在请求期现读，配置刷新后立即生效', async () => {
    useEnv()
    let limit = 5
    const testServer = await createTestServer(
      // 工厂每次执行都回当前 `limit`：`reset()` 会触发一次配置刷新，等价于「配置被整体替换」
      buildServer({ config: () => ({ rateLimit: { limit, window: 60 } }) }),
    )

    for (let index = 0; index < 5; index += 1) {
      expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)
    }

    limit = 1
    await testServer.reset()

    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)
    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(400)

    await testServer.app.close()
  })

  it('rateLimit 路由自定义整条覆盖全局默认（不合并字段）', async () => {
    useEnv()
    const testServer = await createTestServer(
      buildServer(
        // 全局默认 limit 1：若被合并进来，下面的路由第二次就 400
        { config: () => ({ rateLimit: { limit: 1, window: 60 } }) },
        (ctx) => {
          ctx.app.get(
            '/probe',
            { schema: ROUTE_SCHEMA, config: { rateLimit: { limit: 3, window: 60, keys: ['ip'] } } },
            async () => ({ ok: true }),
          )
        },
      ),
    )

    for (let index = 0; index < 3; index += 1) {
      expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)
    }
    expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(400)

    await testServer.app.close()
  })

  it('rateLimit 全局默认规则形状不对：忽略并告警，而不是让每条请求 500', async () => {
    useEnv()
    // `keys` 也在校验范围内：配错时同样退回「不限制」，而不是在 buildKeys 里逐请求抛错
    for (const rateLimit of [{ limit: 'many' }, { limit: 1, window: 60, keys: 'ip' }]) {
      const testServer = await createTestServer(buildServer({ config: () => ({ rateLimit }) }))

      for (let index = 0; index < 5; index += 1) {
        expect((await testServer.app.inject({ method: 'GET', url: '/probe' })).statusCode).toBe(200)
      }

      await testServer.app.close()
    }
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