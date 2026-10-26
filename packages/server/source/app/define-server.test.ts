import { describe, expect, expectTypeOf, it } from 'vitest'

import { createPrismaDatabaseModule } from './database.js'
import { defineServer } from './define-server.js'
import { STEP_ORDER } from './steps.js'

import type { ConfigModule, DefineServerOptions, ErrorFactories, LoggerLike } from './types.js'
import type { StepName } from './steps.js'
import type { ModuleAssembly, PrismaErrorConstructors, ServerModule } from './module.js'

const P1_OPT_OUT = {
  context: false,
  response: false,
  cors: false,
  schema: false,
  'rate-limit': false,
  auth: false,
  openapi: false,
  database: false,
} as const

const DUMMY_ERRORS: ErrorFactories = {
  UserError: class extends Error {},
  SystemError: class extends Error {},
}

const TEST_CONFIG: ConfigModule = { loadConfig: () => ({ debug: false, port: 0 }) }

const FAKE_PRISMA_NAMESPACE: PrismaErrorConstructors = {
  PrismaClientKnownRequestError: class extends Error {},
  PrismaClientUnknownRequestError: class extends Error {},
  PrismaClientValidationError: class extends Error {},
  PrismaClientRustPanicError: class extends Error {},
  PrismaClientInitializationError: class extends Error {},
}

class FakeClient {
  public disconnected = false
  public constructor(public readonly args: unknown[] = []) {}
  public async $disconnect(): Promise<void> {
    this.disconnected = true
  }
}

interface TestLog {
  log: LoggerLike
  steps: string[]
  errors: unknown[]
}

function createTestLog(): TestLog {
  const steps: string[] = []
  const errors: unknown[] = []
  const log: LoggerLike = {
    debug: (obj) => {
      const step = (obj as { step?: unknown }).step
      if (typeof step === 'string') {
        steps.push(step)
      }
    },
    info: () => undefined,
    warn: () => undefined,
    error: (obj) => {
      errors.push(obj)
    },
  }
  return { log, steps, errors }
}

function without(list: readonly StepName[], drop: readonly StepName[]): StepName[] {
  return list.filter((step) => !drop.includes(step))
}

function createBaseOptions(overrides: Partial<DefineServerOptions> = {}): DefineServerOptions {
  return {
    serviceName: 'test',
    title: 'Test',
    description: 'Test service',
    errors: DUMMY_ERRORS,
    config: TEST_CONFIG,
    modules: { ...P1_OPT_OUT },
    serverOptions: { port: 0, host: '127.0.0.1' },
    signal: false,
    createServices: () => ({ dispose: () => undefined }),
    registerRouters: () => undefined,
    ...overrides,
  }
}

describe('defineServer 装配期校验', () => {
  it('未知模块名报错（文案逐字对齐 design §3.2）', async () => {
    const modules = { ...P1_OPT_OUT, foo: false } as unknown as ModuleAssembly
    await expect(defineServer(createBaseOptions({ modules }))).rejects.toThrow(
      'Unknown module "foo". Allowed: env, database, redis, context, response, cors, schema, rate-limit, auth, openapi',
    )
  })

  it('重复注册报错', async () => {
    const modules = { ...P1_OPT_OUT, cors: { name: 'cors' }, redis: { name: 'cors' } } as ModuleAssembly
    await expect(defineServer(createBaseOptions({ modules }))).rejects.toThrow('Module "cors" registered twice')
  })

  it('键名不符报错', async () => {
    const modules = { ...P1_OPT_OUT, redis: { name: 'mysql' } } as unknown as ModuleAssembly
    await expect(defineServer(createBaseOptions({ modules }))).rejects.toThrow(
      'Module key "redis" != module.name "mysql"',
    )
  })

  it('dependsOn 指向被跳过的模块报错', async () => {
    const modules = {
      ...P1_OPT_OUT,
      database: false,
      redis: { name: 'redis', dependsOn: ['database'] },
    } as ModuleAssembly
    await expect(defineServer(createBaseOptions({ modules }))).rejects.toThrow(
      'Module "redis" depends on "database" which is disabled',
    )
  })

  it('P1 未实现模块未显式 false 报错', async () => {
    const modules: ModuleAssembly = {
      context: false,
      cors: false,
      schema: false,
      'rate-limit': false,
      auth: false,
      openapi: false,
      database: false,
    }
    await expect(defineServer(createBaseOptions({ modules }))).rejects.toThrow(
      'Module "response" is not implemented until P3; pass false to opt out',
    )
  })

  it('过渡期报错按真实阶段号：openapi = P2、auth = P4', async () => {
    const modulesWithoutOpenapi: ModuleAssembly = {
      context: false,
      response: false,
      cors: false,
      schema: false,
      'rate-limit': false,
      auth: false,
      database: false,
    }
    await expect(defineServer(createBaseOptions({ modules: modulesWithoutOpenapi }))).rejects.toThrow(
      'Module "openapi" is not implemented until P2; pass false to opt out',
    )

    const modulesWithoutAuth: ModuleAssembly = {
      context: false,
      response: false,
      cors: false,
      schema: false,
      'rate-limit': false,
      openapi: false,
      database: false,
    }
    await expect(defineServer(createBaseOptions({ modules: modulesWithoutAuth }))).rejects.toThrow(
      'Module "auth" is not implemented until P4; pass false to opt out',
    )
  })

  it('未显式提供 database 报错（提示需 createPrismaDatabaseModule({...}) 或 false）', async () => {
    const modules: ModuleAssembly = {
      context: false,
      response: false,
      cors: false,
      schema: false,
      'rate-limit': false,
      auth: false,
      openapi: false,
    }
    await expect(defineServer(createBaseOptions({ modules }))).rejects.toThrow(
      'Module "database" requires createPrismaDatabaseModule({...}) or false',
    )
  })

  it('装配期报错发生在 promise resolve 之前（不拖到 listen）', async () => {
    const promise = defineServer(createBaseOptions({ modules: { ...P1_OPT_OUT, database: false, redis: { name: 'redis', dependsOn: ['database'] } } as ModuleAssembly }))
    await expect(promise).rejects.toThrow()
  })
})

describe('defineServer 15 步骨架', () => {
  it('production 模式执行完整 15 步且顺序固定', async () => {
    const { log, steps } = createTestLog()
    const app = await defineServer(createBaseOptions({ log, mode: 'production' }))
    try {
      expect(steps).toEqual([...STEP_ORDER])
    } finally {
      await app.close()
    }
  })

  it('test 模式跳过第 10 / 14 步', async () => {
    const { log, steps } = createTestLog()
    const app = await defineServer(createBaseOptions({ log, mode: 'test' }))
    try {
      expect(steps).toEqual(without(STEP_ORDER, ['backgroundWorkers', 'afterReady']))
    } finally {
      await app.close()
    }
  })

  it('openapi-build 模式跳过 [5,6,9,10,14,15]，但保留第 3 / 4 步（决策 10-3）', async () => {
    const { log, steps } = createTestLog()
    const app = await defineServer(createBaseOptions({ log, mode: 'openapi-build' }))
    expect(steps).toEqual(
      without(STEP_ORDER, ['initGlobalConfig', 'initClients', 'initServices', 'backgroundWorkers', 'afterReady', 'listen']),
    )
    expect(steps).toContain('database.createClient')
    expect(steps).toContain('createRedis')
    await app.close()
  })
})

describe('defineServer 跳过语义', () => {
  it('test 模式下 backgroundWorkers / afterReady 确实未执行', async () => {
    let workers = 0
    let ready = 0
    const app = await defineServer(
      createBaseOptions({
        mode: 'test',
        backgroundWorkers: async () => {
          workers += 1
        },
        afterReady: async () => {
          ready += 1
        },
      }),
    )
    await app.close()
    expect(workers).toBe(0)
    expect(ready).toBe(0)
  })

  it('openapi-build 模式下连库/连 Redis 与集合类初始化确实未执行', async () => {
    const calls = { initGlobalConfig: 0, initClients: 0, initServices: 0, workers: 0, ready: 0, routers: 0 }
    const app = await defineServer(
      createBaseOptions({
        mode: 'openapi-build',
        initGlobalConfig: () => {
          calls.initGlobalConfig += 1
        },
        initClients: async () => {
          calls.initClients += 1
        },
        initServices: async () => {
          calls.initServices += 1
        },
        backgroundWorkers: async () => {
          calls.workers += 1
        },
        afterReady: async () => {
          calls.ready += 1
        },
        registerRouters: () => {
          calls.routers += 1
        },
      }),
    )
    await app.close()
    expect(calls).toEqual({ initGlobalConfig: 0, initClients: 0, initServices: 0, workers: 0, ready: 0, routers: 1 })
  })

  it('production 模式下后台 worker / afterReady 都会执行', async () => {
    let workers = 0
    let ready = 0
    const app = await defineServer(
      createBaseOptions({
        mode: 'production',
        backgroundWorkers: async () => {
          workers += 1
        },
        afterReady: async () => {
          ready += 1
        },
      }),
    )
    await app.close()
    expect(workers).toBe(1)
    expect(ready).toBe(1)
  })

  it('database: false 时第 3 步空转，createServices 收到 undefined db', async () => {
    let received: unknown = 'sentinel'
    const app = await defineServer(
      createBaseOptions({
        modules: { ...P1_OPT_OUT, database: false },
        createServices: (ctx) => {
          received = ctx.db
          return {}
        },
      }),
    )
    await app.close()
    expect(received).toBeUndefined()
  })
})

describe('defineServer 模块覆盖与 Db 推断', () => {
  it('Db 泛型从 database 模块推断（决策 10-2，无需强转）', async () => {
    const database = createPrismaDatabaseModule({
      PrismaClient: FakeClient,
      PrismaNamespace: FAKE_PRISMA_NAMESPACE,
    })
    const app = await defineServer({
      serviceName: 'test',
      title: 'Test',
      description: 'Test service',
      errors: DUMMY_ERRORS,
      config: TEST_CONFIG,
      modules: { ...P1_OPT_OUT, database },
      serverOptions: { port: 0, host: '127.0.0.1' },
      signal: false,
      createServices: (ctx) => {
        expectTypeOf(ctx.db).toEqualTypeOf<FakeClient>()
        return {}
      },
      registerRouters: () => undefined,
    })
    await app.close()
  })

  it('整体覆盖 database 模块时使用覆盖实现的 createClient', async () => {
    let created = 0
    const database: ServerModule & {
      createClient: () => unknown
      classifyError: () => null
    } = {
      name: 'database',
      createClient: () => {
        created += 1
        return { tag: 'custom' }
      },
      classifyError: () => null,
    }
    let received: unknown
    const app = await defineServer(
      createBaseOptions({
        modules: { ...P1_OPT_OUT, database: database as unknown as ModuleAssembly['database'] },
        createServices: (ctx) => {
          received = ctx.db
          return {}
        },
      }),
    )
    await app.close()
    expect(created).toBe(1)
    expect(received).toEqual({ tag: 'custom' })
  })
})
