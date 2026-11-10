import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { createAuthMiddleware } from './modules/auth/index.js'
import { createConfigAccess, createConfigRefreshChannel, provideConfig, splitResourceUnits } from './boot/context.js'
import { cleanResourceUnits, disposeResourceUnits, setupResourceUnits } from './boot/lifecycle.js'
import { setConfigRefreshIntervalForTesting } from './boot/steps.js'
import { defineServer, generateOpenApi, refreshConfig, startServer } from './entries.js'
import { routerSchema } from './modules/schema/router-schema.js'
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

/** 路由上只写 role key 引用（`x-permissions` 是 key 数组） */
const PROBE_PERMISSION_KEYS = ['probe.basic']

const ROUTE_SCHEMA = routerSchema({
  operationId: 'probeGet',
  summary: '探测',
  description: '探测路由',
  tags: ['探测'],
  // 角色引用随路由走：出 spec 时进 `x-permissions`，运行期由 auth 与槽位里的元数据一起上报
  permissions: PROBE_PERMISSION_KEYS,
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
    // 两个来源各归各位：操作的角色引用来自文档（`x-permissions` 的 key 数组），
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

describe('boot primitives 直接测试', () => {
  it('splitResourceUnits：解包资源单元、剔除 false、保留裸对象', () => {
    const result = splitResourceUnits({
      database: defineResource({ name: 'db' }, {
        setup: vi.fn(),
        clean: vi.fn(),
        dispose: vi.fn(),
      }),
      cache: false,
      bare: { name: 'plain' },
    })

    expect(result.view).toEqual({ database: { name: 'db' }, bare: { name: 'plain' } })
    expect(result.units.map((unit) => unit.name)).toEqual(['database'])
    expect(result.units[0]?.setup).toBeTypeOf('function')
    expect(result.units[0]?.dispose).toBeTypeOf('function')
    expect(result.units[0]?.clean).toBeTypeOf('function')
  })

  it('createConfigAccess：未就绪时抛 CONFIG_UNAVAILABLE，并在刷新后读到新值', () => {
    const access = createConfigAccess<{ featureFlags: { beta: boolean } }>()

    try {
      access.read()
      throw new Error('expected CONFIG_UNAVAILABLE')
    } catch (error) {
      expect(error).toMatchObject({ type: 'CONFIG_UNAVAILABLE' })
    }

    provideConfig(access, { featureFlags: { beta: false } })
    expect(access.read()).toEqual({ featureFlags: { beta: false } })
    expect(access.view.featureFlags.beta).toBe(false)

    provideConfig(access, { featureFlags: { beta: true } })
    expect(access.view.featureFlags.beta).toBe(true)
    expect(access.read()).toEqual({ featureFlags: { beta: true } })
  })

  it('createConfigRefreshChannel：未 attach 前拒绝，attach 后并发 refresh 复用同一 promise', async () => {
    const channel = createConfigRefreshChannel()

    await expect(channel.refresh()).rejects.toMatchObject({ type: 'CONFIG_UNAVAILABLE' })

    let resolveRefresh!: () => void
    const run = vi.fn(() => new Promise<void>((resolve) => {
      resolveRefresh = resolve
    }))

    channel.attach(run)
    const first = channel.refresh()
    const second = channel.refresh()

    expect(run).toHaveBeenCalledTimes(1)
    expect(first).toBe(second)

    resolveRefresh()
    await Promise.all([first, second])
  })

  it('setup / clean / disposeResourceUnits：顺序符合声明顺序与逆序语义，并且 dispose 失败受吞', async () => {
    const setupCalls: string[] = []
    const cleanCalls: string[] = []
    const disposeCalls: string[] = []

    const units = [
      {
        name: 'first',
        setup: async () => { setupCalls.push('first') },
        clean: async () => { cleanCalls.push('first') },
        dispose: async () => { disposeCalls.push('first') },
      },
      {
        name: 'second',
        setup: async () => { setupCalls.push('second') },
        clean: async () => { cleanCalls.push('second') },
        dispose: async () => { disposeCalls.push('second') },
      },
    ]

    await setupResourceUnits({ units })
    await cleanResourceUnits({ units })
    await disposeResourceUnits({ units })

    expect(setupCalls).toEqual(['first', 'second'])
    expect(cleanCalls).toEqual(['first', 'second'])
    expect(disposeCalls).toEqual(['second', 'first'])

    const broken = [{
      name: 'broken',
      dispose: async () => {
        disposeCalls.push('broken')
        throw new Error('disconnect failed')
      },
    }]

    await expect(disposeResourceUnits({ units: broken })).resolves.toBeUndefined()
    expect(disposeCalls).toContain('broken')
  })

  it('setup / clean 失败时冒泡给调用方', async () => {
    const units = [{
      name: 'broken',
      setup: async () => { throw new Error('setup failed') },
      clean: async () => { throw new Error('clean failed') },
    }]

    await expect(setupResourceUnits({ units })).rejects.toThrow('setup failed')
    await expect(cleanResourceUnits({ units })).rejects.toThrow('clean failed')
  })
})

describe('config 自动更新（内部节拍 + refreshConfig）', () => {
  beforeAll(() => {
    process.env.API_PORT = '0'
  })

  /**
   * 节拍是**框架内部**的，应用侧没有可配项。测试靠这个仅供测试的入口改它：
   * 0 = 只保留手动刷新，避免用例去等 60 秒。
   */
  let restoreInterval: () => void = () => undefined
  function useInterval(intervalMs: number): void {
    restoreInterval = setConfigRefreshIntervalForTesting(intervalMs)
  }
  afterEach(() => {
    restoreInterval()
    restoreInterval = () => undefined
  })

  /** 每次跑 `config` 工厂返回不同的一代，便于区分「读到的是哪一份」 */
  type RefreshableOptions = { failTimes?: number[] }

  function buildRefreshableServer(options: RefreshableOptions = {}) {
    let generation = 0
    const failures = new Set(options.failTimes ?? [])

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => {
        generation += 1
        if (failures.has(generation)) {
          throw new Error(`第 ${generation} 次加载失败`)
        }
        return { generation, featureFlags: { beta: generation >= 2 } }
      },
      clients: () => ({}),
      // 关键写法：传取值函数，构造期不冻结配置（解构 `config` 就等于拷贝启动时那一份）
      services: (ctx) => ({ currentGeneration: (): number => ctx.config.generation }),
      middlewares: () => [],
      routers: ({ app, services }) => {
        app.get('/generation', { schema: ROUTE_SCHEMA }, async () => ({ generation: services.currentGeneration() }))
      },
    })

    return { server, generation: () => generation }
  }

  async function readGeneration(app: Awaited<ReturnType<typeof startServer>>): Promise<number> {
    const response = await app.inject({ method: 'GET', url: '/generation' })
    // 响应统一走信封：`{ status, message, data }`
    return (response.json() as { data: { generation: number } }).data.generation
  }

  it('refreshConfig 后，请求期读到的就是新值（消费点无需重启、无需重建）', async () => {
    useInterval(0)
    const { server } = buildRefreshableServer()
    const app = await startServer(server)

    expect(await readGeneration(app)).toBe(1)

    await refreshConfig(app)
    expect(await readGeneration(app)).toBe(2)

    await refreshConfig(app)
    expect(await readGeneration(app)).toBe(3)

    await app.close()
  })

  it('按内部节拍自动重跑（应用不需要也没法配置它）', async () => {
    useInterval(20)
    const { server, generation } = buildRefreshableServer()
    const app = await startServer(server)

    expect(generation()).toBe(1)

    // 轮询而不是死等固定时长：节拍是 real timer，机器忙时不能假设「等 60ms 一定跑过两轮」
    await vi.waitFor(() => expect(generation()).toBeGreaterThan(1), { timeout: 2000, interval: 10 })
    expect(await readGeneration(app)).toBe(generation())

    await app.close()
  })

  it('节拍为 0 时只剩手动刷新', async () => {
    useInterval(0)
    const { server, generation } = buildRefreshableServer()
    const app = await startServer(server)

    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(generation()).toBe(1)

    await refreshConfig(app)
    expect(generation()).toBe(2)

    await app.close()
  })

  it('重跑失败时 fail-open：保留上一份配置，只记日志；手动刷新把错误抛给调用方', async () => {
    useInterval(0)
    const { server } = buildRefreshableServer({ failTimes: [2] })
    const app = await startServer(server)

    expect(await readGeneration(app)).toBe(1)

    // 第 2 次加载失败 → 值不变
    await expect(refreshConfig(app)).rejects.toThrow('第 2 次加载失败')
    expect(await readGeneration(app)).toBe(1)

    // 恢复后再刷，回到正常链路（失败没有污染内部状态）
    await refreshConfig(app)
    expect(await readGeneration(app)).toBe(3)

    await app.close()
  })

  it('first load 失败仍然让启动失败（没有「上一份」可留）', async () => {
    useInterval(0)
    const { server } = buildRefreshableServer({ failTimes: [1] })

    await expect(startServer(server)).rejects.toThrow('第 1 次加载失败')
  })

  it('关闭后节拍停止（不再重跑 config 工厂）', async () => {
    useInterval(20)
    const { server, generation } = buildRefreshableServer()
    const app = await startServer(server)

    await vi.waitFor(() => expect(generation()).toBeGreaterThan(1), { timeout: 2000, interval: 10 })

    await app.close()

    const afterClose = generation()
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(generation()).toBe(afterClose)
  })

  it('出 spec 路径的实例没有可刷新的配置：refreshConfig 抛 CONFIG_UNAVAILABLE', async () => {
    // 出 spec 路径同样走 `buildContext`（通道按实例登记），但 `config` 槽位从不运行 →
    // 通道一直是「未接上」，与 `ctx.config` 读到即抛是同一口径
    const { createDocumentContext } = await import('./boot/steps.js')
    useInterval(0)
    const { server } = buildRefreshableServer()
    const ctx = createDocumentContext(server, { ENV: 'development' } as never)

    await expect(refreshConfig(ctx.app)).rejects.toMatchObject({ type: 'CONFIG_UNAVAILABLE' })
    await ctx.app.close()
  })

  it('不是本框架装配出来的实例：refreshConfig 抛 CONFIG_UNAVAILABLE（而不是 undefined.refresh）', async () => {
    const { default: Fastify } = await import('fastify')
    const app = Fastify()
    await expect(refreshConfig(app)).rejects.toMatchObject({ type: 'CONFIG_UNAVAILABLE' })
    await app.close()
  })
})

describe('ctx.config 是稳定的 Proxy 活视图', () => {
  beforeAll(() => {
    process.env.API_PORT = '0'
  })

  it('深层活视图：存进别的对象、构造期解构出的嵌套值，刷新后都读到当前那一份', async () => {
    let restore = setConfigRefreshIntervalForTesting(0)
    let generation = 0

    // 最容易被写坏的形态：构造期把 `ctx.config` 交给别人长期持有（甚至解构出 `flags` 的引用）
    const holders: { proxy: Record<string, unknown> } = { proxy: {} }
    const flagsAtConstruction: { value: { beta: boolean } | undefined } = { value: undefined }

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => {
        generation += 1
        return { generation, featureFlags: { beta: generation >= 2 } }
      },
      clients: () => ({}),
      services: (ctx) => {
        holders.proxy = ctx.config as unknown as Record<string, unknown>
        flagsAtConstruction.value = ctx.config.featureFlags
        // 最尖锐的形态：构造期就把嵌套值解构出来，之后只用这个局部变量
        const { featureFlags } = ctx.config
        return {
          // 每次现读：跟随更新
          betaNow: (): boolean => (holders.proxy as { featureFlags: { beta: boolean } }).featureFlags.beta,
          // 构造期取出的嵌套对象：深层代理让它照样跟随（解构不再是陷阱）
          betaHeld: (): boolean => flagsAtConstruction.value?.beta ?? false,
          betaDestructured: (): boolean => featureFlags.beta,
        }
      },
      middlewares: () => [],
      routers: ({ app, services }) => {
        app.get('/beta', { schema: ROUTE_SCHEMA }, async () => ({
          now: services.betaNow(),
          held: services.betaHeld(),
          destructured: services.betaDestructured(),
        }))
      },
    })

    const app = await startServer(server)
    restore()

    type Snapshot = { now: boolean; held: boolean; destructured: boolean }

    const read = async (): Promise<Snapshot> => {
      const response = await app.inject({ method: 'GET', url: '/beta' })
      return (response.json() as { data: Snapshot }).data
    }

    expect(await read()).toEqual({ now: false, held: false, destructured: false })

    restore = setConfigRefreshIntervalForTesting(0)
    await refreshConfig(app)

    // 深层代理：现读、构造期抓住的嵌套对象、构造期解构出的局部变量，三者都跟随到第 2 代
    expect(await read()).toEqual({ now: true, held: true, destructured: true })

    restore()
    await app.close()
  })

  it('子代理身份稳定、数组照常可用、写入被拒', async () => {
    const restore = setConfigRefreshIntervalForTesting(0)
    let seen: Record<string, unknown> = {}

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({ cors: { enabled: true, origins: ['https://a.example', 'https://b.example'] } }),
      clients: () => ({}),
      services: (ctx) => {
        const { cors } = ctx.config
        seen = {
          // 同一路径恒回同一个代理：身份稳定，可以拿去做 WeakMap 键 / 依赖比较
          sameChild: ctx.config.cors === ctx.config.cors,
          sameArray: cors.origins === cors.origins,
          isArray: Array.isArray(cors.origins),
          spread: [...cors.origins],
          mapped: cors.origins.map((origin) => origin.toUpperCase()),
          json: JSON.parse(JSON.stringify(cors)) as unknown,
          // 读取不是快照的证明：解构出来的 cors 仍然是活视图
          destructuredEnabled: cors.enabled,
        }
        const writeBlocked = ((): boolean => {
          try {
            (cors as { enabled: boolean }).enabled = false
            return false
          } catch {
            return true
          }
        })()
        seen.writeBlocked = writeBlocked
        return {}
      },
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server)
    restore()
    await app.close()

    expect(seen).toEqual({
      sameChild: true,
      sameArray: true,
      isArray: true,
      spread: ['https://a.example', 'https://b.example'],
      mapped: ['HTTPS://A.EXAMPLE', 'HTTPS://B.EXAMPLE'],
      json: { enabled: true, origins: ['https://a.example', 'https://b.example'] },
      destructuredEnabled: true,
      writeBlocked: true,
    })
  })

  it('代理转发 ownKeys / in / JSON 序列化（不是一个空对象）', async () => {
    const restore = setConfigRefreshIntervalForTesting(0)
    let seen: Record<string, unknown> = {}

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({ alpha: 1, beta: 'two' }),
      clients: () => ({}),
      services: (ctx) => {
        seen = {
          keys: Object.keys(ctx.config).sort(),
          inAlpha: 'alpha' in ctx.config,
          json: JSON.parse(JSON.stringify(ctx.config)) as unknown,
        }
        return {}
      },
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server)
    restore()
    await app.close()

    expect(seen).toEqual({
      keys: ['alpha', 'beta'],
      inAlpha: true,
      json: { alpha: 1, beta: 'two' },
    })
  })
})
