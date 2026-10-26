import type { DatabaseModule, ModuleName, ServerModule } from './module.js'

/**
 * 默认 `env` 模块（P1 空实现）。
 *
 * `loadEnvFiles()` 是独立导出、在骨架之前调用（决策 #5），因此这里只作为「封闭集合内的合法名字」存在。
 */
export function createEnvModule(): ServerModule {
  return { name: 'env' }
}

/**
 * 默认 `database` 模块（P1 空实现：不建连）。
 *
 * common 无法引用各仓生成的 Prisma client（决策 #8），所以连接实现必须由调用方经
 * `modules: { database: createPrismaDatabaseModule({ PrismaClient, PrismaNamespace }) }` 注入；
 * 若确实不需要数据层，请显式 `modules: { database: false }`。
 */
export function createDatabaseModule(): DatabaseModule {
  return {
    name: 'database',
    createClient: () => undefined,
    classifyError: () => null,
    dispose: async () => undefined,
  }
}

/**
 * 默认 `redis` 模块（P1 透传）。
 *
 * 骨架只持有 `createRedis()` 返回的 `{ client, dispose }`；未传 `createRedis` 时第 4 步空转
 * （notice 即是此形态）。
 */
export function createRedisModule(): ServerModule {
  return {
    name: 'redis',
    steps: {
      createRedis: (ctx) => {
        const handle = ctx.options.createRedis?.(ctx.options.config)
        if (handle) {
          ctx.state.redis = handle
        }
      },
    },
  }
}

/** P1 真有默认实现的三个模块（`env` / `database` / `redis`） */
export function createDefaultModules(): Partial<Record<ModuleName, ServerModule>> {
  return {
    env: createEnvModule(),
    database: createDatabaseModule(),
    redis: createRedisModule(),
  }
}
