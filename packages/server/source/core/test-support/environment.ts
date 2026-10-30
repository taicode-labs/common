import { loadEnvironment, resolveConfigEnv } from '../env.js'
import { resolveTestDatabase } from './database.js'

import type { ConfigEnv, EnvironmentMode } from '../env.js'

/**
 * `prepareEnvironment()` —— **工具进程（不属于任何入口的进程）准备环境的唯一出口**。
 *
 * ## 为什么只有一个函数，而不是「加载 env」+「三道闸门」六个名字
 *
 * 这两件事拆开导出，等于把**顺序**交给每个仓自己排：先加载还是先判环境？比较隔离时
 * `DATABASE_URL` 是加载前还是加载后的值？历史上四个仓排出了四种顺序，其中两种把环境闸门
 * 放在了加载之前（判的是一个空的 `ENV`）——守卫于是变成装饰。
 *
 * 顺序本身就是安全前提，所以它只能固化在框架里：
 *
 * ```
 * 加载 env 分层（运行期三层；测试模式无条件叠 .env.test / .env.test.local，ENV 未给时兜底 test）
 *   → 环境闸门（ENV 必须可清理）
 *   → 结算测试连接串（显式 TEST_DATABASE_URL 优先，否则由 DATABASE_URL 派生 +_test，幂等）
 *   → schema 闸门（必须以 _test 结尾）
 *   → 隔离闸门（给出应用目标时才比较，见 `appDatabaseUrl` / `assertIsolation`）
 *   → 回写 process.env.DATABASE_URL
 * ```
 *
 * 各道闸门的**实现**仍在 `./database.ts`（与 `createTestServer` 共用同一份，不复制）。
 *
 * ## 谁调用它
 *
 * | 调用方 | 用法 |
 * |---|---|
 * | `createTestServer` | `prepareEnvironment({ mode: 'test', ... })`（框架内部，同一份顺序） |
 * | `vitest.config.ts` | `prepareEnvironment({ mode: 'test', assertIsolation: true })` → 取 `testDatabaseUrl` 喂 `test.env` |
 * | `global-setup.ts` | `prepareEnvironment({ mode: 'test' })` → 取 `testDatabaseUrl` 喂 `prisma db push` |
 * | `prisma.config.ts` / `scripts/*.ts` / 配置模块 | `prepareEnvironment()`（运行期三层，无闸门） |
 *
 * 工具进程不被任何入口覆盖（`startServer` / `createTestServer` 都没跑），不调本函数就只能读到
 * 未加载的 env。
 */
export interface PrepareEnvironmentOptions {
  /**
   * `runtime`（默认）三层开发分层；`test` 无条件叠加测试层并跑三道闸门。
   *
   * 测试入口的默认身份就是测试，所以 `test` 模式下 `ENV` 未给时兜底成 `test`——不要求
   * 调用方再声明一次（漏写就会变成「环境必须是 development/test」的莫名报错）。
   */
  mode?: EnvironmentMode
  /** 环境标记；缺省读**加载后**的 `process.env.ENV`（`test` 模式已兜底） */
  env?: string
  /** 显式应用连接串（隔离闸门的基准）；与 `assertIsolation` 二选一，给了就用它 */
  appDatabaseUrl?: string
  /**
   * 用**加载后**的 `process.env.DATABASE_URL` 当应用目标跑隔离闸门。
   *
   * 只适合**看得到应用目标**的地方（`vitest.config.ts`）。vitest worker 内不要开：
   * 那里 `DATABASE_URL` 早已被改写成测试目标，比较恒等于「自比自」。
   */
  assertIsolation?: boolean
  /** 显式测试连接串；缺省 `process.env.TEST_DATABASE_URL`，再缺省由应用连接串派生 */
  testDatabaseUrl?: string
}

/** `prepareEnvironment()` 的产物：固定约定 env + （`test` 模式）结算好的测试连接串 */
export interface PreparedEnvironment {
  /** 加载后的固定约定值；`test` 模式下 `DATABASE_URL` 已被改写成测试目标 */
  env: ConfigEnv
  /** 仅 `test` 模式有值：已过三道闸门的测试连接串（`runtime` 模式为 `undefined`） */
  testDatabaseUrl?: string
}

export function prepareEnvironment(options: PrepareEnvironmentOptions = {}): PreparedEnvironment {
  const test = options.mode === 'test'

  // 1) 加载：层名 / 顺序 / 覆盖规则全在 `core/env.ts`，调用方只表达「哪种环境」
  const loaded = loadEnvironment(test ? { mode: 'test' } : {})

  if (!test) {
    return { env: loaded }
  }

  // 2) 三道闸门 + 结算：顺序固化在 `resolveTestDatabase` 内部
  const appDatabaseUrl =
    options.appDatabaseUrl ?? (options.assertIsolation ? loaded.DATABASE_URL : undefined)

  const testDatabaseUrl = resolveTestDatabase({
    env: options.env ?? loaded.ENV,
    appDatabaseUrl,
    testDatabaseUrl: options.testDatabaseUrl,
  })

  // 3) 强制改写：`resources(ctx)` 只读 `ctx.env.DATABASE_URL`，业务不可能因漏配连到应用库
  process.env.DATABASE_URL = testDatabaseUrl

  // 取快照必须在回写之后：`resources` / `config` 读的就是这份
  return { env: resolveConfigEnv(), testDatabaseUrl }
}
