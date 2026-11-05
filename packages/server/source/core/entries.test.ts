import { beforeAll, describe, expect, it, vi } from 'vitest'

import { createAuthMiddleware } from '../auth/index.js'
import { defineServer, generateOpenApi, startServer } from './entries.js'
import { routerSchema } from './modules/schema/builders.js'
import { defineResource } from './resource.js'

import type { PermissionRoleDefinition } from './types.js'

const IDENTITY = { service: 'probe', title: 'Probe', version: '0.0.0' }

/** env 扩展测试用的声明类型（具名；也作为 `defineServer<ProbeEnv>` 的显式泛型实参） */
type ProbeEnv = { SERVICE_TOKEN?: string }

/** 服务级角色声明（`defineServer({ permissions })`）：角色元数据声明一次 */
const PROBE_ROLES = [
  {
    key: 'probe.basic',
    name: '探测基本权限',
    description: '允许调用探测路由',
    global: true,
  },
]

/** 路由上只写 role key 引用（`x-permission` 是 key 数组） */
const PROBE_PERMISSION_KEYS = ['probe.basic']

const ROUTE_SCHEMA = routerSchema({
  operationId: 'probeGet',
  summary: '探测',
  description: '探测路由',
  tags: ['探测'],
  // 角色引用随路由走：出 spec 时进 `x-permission`，运行期由 auth 与槽位里的元数据一起上报
  permission: PROBE_PERMISSION_KEYS,
})

/**
 * 出 spec 用的定义：`config` 工厂**故意抛错**、`middlewares` 工厂记调用次数。
 *
 * 两者都能跑通就证明：出 spec 路径**既不需要配置有效**，**也不装配任何中间件**
 * （它的文档只取决于路由声明 + zod 转换）。
 */
function buildServer(registerPermissionOperations: () => Promise<void>, onMiddlewares = vi.fn()) {
  return defineServer({
    app: IDENTITY,
    // 角色元数据在槽位里声明一次（出 spec 不构造任何东西，所以这里也不该被读取）
    permissions: { roles: PROBE_ROLES },
    resources: () => ({}),
    config: () => {
      throw new Error('config 不应在出 spec 路径被调用')
    },
    clients: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => {
      onMiddlewares()

      return [
        createAuthMiddleware(ctx, {
          client: { verify: async () => ({ user: {}, token: 't' }), registerPermissionOperations },
        }),
      ]
    },
    routers: ({ app }) => {
      app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
    },
  })
}

/** 启动用的定义：`config` 正常返回值（`startServer` 会跑它）。 */
function buildStartableServer(registerPermissionOperations: () => Promise<void>, roles: readonly PermissionRoleDefinition[] = PROBE_ROLES) {
  return defineServer({
    app: IDENTITY,
    permissions: { roles },
    resources: () => ({}),
    config: () => ({ server: { cookieNames: ['token'] } }),
    clients: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => [
      createAuthMiddleware(ctx, {
        client: { verify: async () => ({ user: {}, token: 't' }), registerPermissionOperations },
      }),
    ],
    routers: ({ app }) => {
      app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
    },
  })
}

describe('generateOpenApi', () => {
  it('产出完整文档（含框架系统路由与业务路由）', async () => {
    const spec = await generateOpenApi(buildServer(async () => {}))

    expect(Object.keys(spec.paths ?? {})).toEqual(
      expect.arrayContaining(['/', '/health', '/system/openapi', '/system/info', '/probe']),
    )
    expect(spec.info).toEqual({ title: 'Probe', version: '0.0.0' })
    expect(spec.openapi).toBe('3.0.3')
  })

  it('不向鉴权提供方提交权限目录（构建期不产生写操作）', async () => {
    const registerPermissionOperations = vi.fn(async () => {})

    await generateOpenApi(buildServer(registerPermissionOperations))

    expect(registerPermissionOperations).not.toHaveBeenCalled()
  })

  it('不装配中间件（文档只取决于路由声明，副作用随之消失）', async () => {
    const onMiddlewares = vi.fn()

    await generateOpenApi(buildServer(async () => {}, onMiddlewares))

    // `auth` 单元在出文档路径里压根不会被构造——这是「不向鉴权方写数据」的根因，
    // 而不是靠某个入口标记把它关掉。
    expect(onMiddlewares).not.toHaveBeenCalled()
  })

  it('不构造 resources / config / clients / services（文档不来自它们，构造它们只为了跑服务）', async () => {
    const onResources = vi.fn()
    const onServices = vi.fn()
    const onClients = vi.fn()

    const server = defineServer({
      app: IDENTITY,
      resources: () => {
        onResources()
        return {}
      },
      config: () => {
        throw new Error('config 不应在出 spec 路径被调用')
      },
      clients: () => {
        onClients()
        return {}
      },
      services: () => {
        onServices()
        return {}
      },
      middlewares: () => [],
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const spec = await generateOpenApi(server)

    expect(onResources).not.toHaveBeenCalled()
    expect(onClients).not.toHaveBeenCalled()
    expect(onServices).not.toHaveBeenCalled()
    // 传的是空 services 占位，路由仍能正常注册并进入文档
    expect(Object.keys(spec.paths ?? {})).toContain('/probe')
  })

  it('不跑 config 槽位（出 spec 不要求配置有效）', async () => {
    // `config` 工厂本身就会抛错，能出 spec 即证明它没被调用
    await expect(generateOpenApi(buildServer(async () => {}))).resolves.toBeDefined()
  })

  it('不监听端口（不占用 API_PORT）', async () => {
    const spec = await generateOpenApi(buildServer(async () => {}))

    expect(spec.servers).toEqual([{ url: '/' }])
  })

  it('业务路由违反 schema 契约时出 spec 直接失败（不给漏声明留活路）', async () => {
    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      clients: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: ({ app }) => {
        // 故意不声明 schema，验证运行期守卫
        app.get('/bad', async () => ({ ok: true }))
      },
    })

    await expect(generateOpenApi(server)).rejects.toThrow(/GET \/bad 缺少 schema/)
  })
})

describe('startServer', () => {
  // 入口一定 listen，所以这里要一个合法端口：`0` 让内核分配空闲端口，测试不抢固定端口
  beforeAll(() => {
    process.env.API_PORT = '0'
  })

  it('运行期照常提交权限目录（与出 spec 入口相反）', async () => {
    const registerPermissionOperations = vi.fn(async () => {})

    const app = await startServer(buildStartableServer(registerPermissionOperations))

    // `startServer` 的契约就是「一定 listen」：端口交给内核分配（`API_PORT=0`），不靠开关
    expect(app.server.listening).toBe(true)
    // startServer 内部已 `ready()`，钩子应在返回前执行完
    expect(registerPermissionOperations).toHaveBeenCalledTimes(1)

    const [payload] = registerPermissionOperations.mock.calls[0] as unknown as [
      {
        service: string
        version: string
        operations: { operation: string; permissions: string[] }[]
        roles: { key: string; name: string; description: string; global: boolean }[]
      },
    ]
    expect(payload.service).toBe('probe')
    expect(payload.version).toBe('0.0.0')
    expect(payload.operations.map((item) => item.operation)).toEqual(
      expect.arrayContaining(['probeGet', 'getOpenApiDocument']),
    )
    // 两个来源各归各位：操作的角色引用来自文档（`x-permission` 的 key 数组），
    // 角色元数据来自 `defineServer({ permissions })` 槽位
    expect(payload.roles).toEqual(PROBE_ROLES)
    expect(payload.operations.find((item) => item.operation === 'probeGet')?.permissions).toEqual(
      PROBE_PERMISSION_KEYS,
    )

    await app.close()
  })

  it('角色声明按 key 去重（后者覆盖前者），空 key / 空 name 被丢弃', async () => {
    const registerPermissionOperations = vi.fn(async () => {})

    const app = await startServer(
      buildStartableServer(registerPermissionOperations, [
        { key: 'probe.basic', name: '旧名称', description: '旧描述', global: false },
        { key: '', name: '空 key', description: '', global: true },
        { key: 'probe.admin', name: '', description: '', global: true },
        { key: 'probe.basic', name: '探测基本权限', description: '允许调用探测路由', global: true },
      ]),
    )

    const [payload] = registerPermissionOperations.mock.calls[0] as unknown as [
      { roles: { key: string; name: string; description: string; global: boolean }[] },
    ]
    // 同一 key 只留一份，且是**后者整条覆盖**（不是字段级 merge）
    expect(payload.roles).toEqual(PROBE_ROLES)

    await app.close()
  })

  it('clients 在 config 之后、services 之前构造，并被 services / middlewares / routers 共享同一实例', async () => {
    const order: string[] = []
    const seen: Record<string, unknown> = {}

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => {
        order.push('config')
        return { account: { serviceUrl: 'https://account.invalid' } }
      },
      clients: (ctx) => {
        order.push('clients')
        // 客户端地址来自业务配置（不是 env）——这正是它不能放进 resources 的原因
        return { account: { baseUrl: ctx.config.account.serviceUrl } }
      },
      services: (ctx) => {
        order.push('services')
        // 两个 service 拿到的是**同一份**客户端实例：services 之间禁止互依，只能靠这一层共享
        seen.serviceFirst = ctx.clients.account
        seen.serviceSecond = ctx.clients.account
        return {}
      },
      middlewares: (ctx) => {
        seen.middleware = ctx.clients.account
        return []
      },
      routers: (ctx) => {
        order.push('routers')
        seen.router = ctx.clients.account
        ctx.app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const app = await startServer(server)

    expect(order).toEqual(['config', 'clients', 'services', 'routers'])
    expect(seen.serviceFirst).toEqual({ baseUrl: 'https://account.invalid' })
    expect(seen.serviceSecond).toBe(seen.serviceFirst)
    expect(seen.middleware).toBe(seen.serviceFirst)
    expect(seen.router).toBe(seen.serviceFirst)

    await app.close()
  })

  it('clients 阶段在 services 之后关闭（服务 dispose 时外部客户端仍可用）', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      clients: (ctx) => {
        ctx.disposer.add(() => {
          order.push('clients')
        })
        return {}
      },
      services: (ctx) => {
        ctx.disposer.add(() => {
          order.push('services')
        })
        return {}
      },
      middlewares: () => [],
      routers: () => {},
    })

    const app = await startServer(server)
    await app.close()

    expect(order).toEqual(['services', 'clients'])
  })

  it('middlewares 按**数组顺序**注册（顺序即书写顺序，不受键名影响）', async () => {
    const order: string[] = []
    const unit = (name: string) => ({ name, register: () => { order.push(name) } })

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      // 故意用「纯数字会被对象重排」的反例命名，证明数组顺序不被引擎重排
      middlewares: () => [unit('2-first'), unit('1-second'), unit('cors')],
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const app = await startServer(server)
    expect(order).toEqual(['2-first', '1-second', 'cors'])
    await app.close()
  })

  it('裸注册函数也能进数组（框架补占位名）', async () => {
    let called = false

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [() => { called = true }],
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const app = await startServer(server)
    expect(called).toBe(true)
    await app.close()
  })

  it('clients 槽位可省略（CL 退化为空，services/middlewares/routers 照常）', async () => {
    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      // 不写 clients
      services: () => ({}),
      middlewares: () => [],
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const app = await startServer(server)
    const res = await app.inject({ method: 'GET', url: '/probe' })
    expect(res.statusCode).toBe(200)
    await app.close()
  })

  it('env 扩展：手写首位泛型 Env 即可（defineServer<Env>({...})），值取内置加载后的 process.env（框架不提供自定义加载）', async () => {
    const seen: Record<string, unknown> = {}
    // 内置加载逻辑把它读进来；应用只在泛型上声明类型，不参与加载
    process.env.SERVICE_TOKEN = 'from-process-env'

    // Env 排泛型首位 → 可单独手写；ctx.env 随之带上 SERVICE_TOKEN 的类型
    const server = defineServer<ProbeEnv>({
      app: IDENTITY,
      resources: (ctx) => {
        seen.fromResources = ctx.env.SERVICE_TOKEN
        return {}
      },
      config: (ctx) => {
        // config 的 ctx.env 同样带上了扩展类型
        seen.fromConfig = ctx.env.SERVICE_TOKEN
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const app = await startServer(server)
    expect(seen.fromResources).toBe('from-process-env')
    expect(seen.fromConfig).toBe(seen.fromResources)
    delete process.env.SERVICE_TOKEN
    await app.close()
  })
})

/** `resources` 单元生命周期用例的开关（缺省两项都造） */
type ProbeLifecycle = { setup?: boolean; dispose?: boolean }

describe('resources 单元生命周期（setup / dispose）', () => {
  /** 造一个「记录调用」的资源单元 */
  function probeResource(order: string[], name: string, lifecycle: ProbeLifecycle = {}) {
    const { setup = true, dispose = true } = lifecycle
    const client = { name }

    return defineResource(client, {
      ...(setup ? { setup: () => { order.push(`setup:${name}`) } } : {}),
      ...(dispose ? { dispose: () => { order.push(`dispose:${name}`) } } : {}),
    })
  }

  it('setup 在 resources 之后、config 之前，逐项按声明序执行', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: () => {
        order.push('resources')
        return { first: probeResource(order, 'first'), second: probeResource(order, 'second') }
      },
      config: () => {
        order.push('config')
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    const app = await startServer(server)

    expect(order).toEqual(['resources', 'setup:first', 'setup:second', 'config'])

    await app.close()
  })

  it('消费方拿到的是解包后的值，不是单元外壳', async () => {
    const order: string[] = []
    let seen: unknown

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({ database: probeResource(order, 'database') }),
      config: (ctx) => {
        seen = ctx.resources.database
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    const app = await startServer(server)

    // 看到的是裸 client（`{ name: 'database' }`），没有 `value` / `setup` 外壳
    expect(seen).toEqual({ name: 'database' })

    await app.close()
  })

  it('裸对象（无单元外壳）照旧可用，不产生 setup / dispose 调用', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({ bare: { name: 'bare' } }),
      config: () => ({ picked: true }),
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    const app = await startServer(server)
    await app.close()

    expect(order).toEqual([])
  })

  it('setup 在每次装配时都跑（不做一次性记忆，迁移本身靠状态判定）', async () => {
    const order: string[] = []
    const server = defineServer({
      app: IDENTITY,
      resources: () => ({ database: probeResource(order, 'database', { dispose: false }) }),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    const first = await startServer(server)
    await first.close()
    const second = await startServer(server)
    await second.close()

    expect(order).toEqual(['setup:database', 'setup:database'])
  })

  it('setup 抛错时装配中断（config 不跑），错误冒泡给入口', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({
        database: defineResource({ name: 'database' }, {
          setup: () => {
            throw new Error('migrate failed')
          },
        }),
      }),
      config: () => {
        order.push('config')
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    await expect(startServer(server)).rejects.toThrow(/migrate failed/)
    expect(order).toEqual([])
  })

  it('dispose 按声明序**逆序**执行，排在 flushResources（disposer）之前', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: (ctx) => {
        ctx.disposer.add(() => {
          order.push('disposer:resources')
        })

        return { first: probeResource(order, 'first'), second: probeResource(order, 'second') }
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    const app = await startServer(server)
    order.length = 0
    await app.close()

    expect(order).toEqual(['dispose:second', 'dispose:first', 'disposer:resources'])
  })

  it('单个资源 dispose 失败不阻断其他资源（同阶段语义）', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({
        broken: defineResource({ name: 'broken' }, {
          dispose: () => {
            throw new Error('disconnect failed')
          },
        }),
        healthy: probeResource(order, 'healthy', { setup: false }),
      }),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => {},
    })

    const app = await startServer(server)
    await expect(app.close()).resolves.toBeUndefined()

    // 逆序：healthy 先于 broken；broken 抛错被吞，healthy 已经跑过
    expect(order).toEqual(['dispose:healthy'])
  })

  it('出 spec 路径既不构造 resources，也不跑 setup', async () => {
    const onSetup = vi.fn()

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({ database: defineResource({ name: 'database' }, { setup: onSetup }) }),
      config: () => {
        throw new Error('config 不应在出 spec 路径被调用')
      },
      services: () => ({}),
      middlewares: () => [],
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    await generateOpenApi(server)

    expect(onSetup).not.toHaveBeenCalled()
  })
})
