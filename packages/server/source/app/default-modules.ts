import type { ModuleName, ServerModule } from './module.js'

/**
 * 默认 `env` 模块（P1 空实现）。
 *
 * `loadEnvFiles()` 是独立导出、在骨架之前调用（决策 #5），因此这里只作为「封闭集合内的合法名字」存在。
 */
export function createEnvModule(): ServerModule {
  return { name: 'env' }
}

/**
 * P1 默认 `redis` 模块（透传）。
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

/**
 * P1 有默认实现的模块（`env` / `redis`）。
 *
 * ⚠️ 故意不含 `database`：common 无法引用各仓生成的 Prisma client（决策 #8），给个「不建连」的
 * 空实现会埋下静默无 DB 的雷，因此 `database` 必须由调用方**显式**给出
 * `createPrismaDatabaseModule({ ... })` 或 `false`（装配期强制，见 `assemble.ts`）。
 */
export function createDefaultModules(): Partial<Record<ModuleName, ServerModule>> {
  return {
    env: createEnvModule(),
    redis: createRedisModule(),
  }
}
