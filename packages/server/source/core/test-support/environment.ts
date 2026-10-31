import { loadEnvironment, resolveConfigEnv } from '../env.js'
import { resolveTestDatabase } from './database.js'

import type { ConfigEnv } from '../env.js'

/**
 * **工具进程**的环境出口。
 *
 * `startServer` / `createTestServer` 覆盖不到的进程（`prisma.config.ts`、`scripts/*.ts`、以及被
 * 它们静态 import 的配置模块）只能自己开口要 env：ES 模块顶层求值早于入口函数执行，所以
 * 「入口里加载 env」救不了这些文件。
 *
 * 只加载、不做任何闸门——运行期配置不该带上测试闸门，那会给正常启动平白加一道无关检查。
 * 幂等：重复调用只是重复读 `dotenv`。
 */
export function loadRuntimeEnvironment(): ConfigEnv {
  return loadEnvironment()
}

/**
 * 结算**测试**数据库目标：加载测试层 → 闸门 → 结算 → 把测试连接串注入返回的 env 快照。
 *
 * **`createTestServer` 的私有步骤，不对外导出。** 导出它等于让调用方自己决定「什么时候跑
 * 闸门、按什么顺序」，而顺序本身就是安全前提。
 *
 * 顺序（固定，不开放重排）：
 * ```
 * 加载 .env.dev < .env < .env.local < .env.test < .env.test.local（ENV 未给时兜底 test）
 *   → 环境闸门（ENV 必须可清理）
 *   → 结算（显式 TEST_DATABASE_URL 优先，否则由 DATABASE_URL 派生 +_test，幂等）
 *   → schema 闸门（必须以 _test 结尾）
 *   → 把测试连接串写进**返回的 env 快照**（不碰全局 process.env）
 * ```
 *
 * **为什么不再改写 `process.env.DATABASE_URL`**：那是进程级副作用——同一进程里并行跑多个
 * `createTestServer`（或测试与被测代码共享进程）时会互相覆写，谁最后写谁赢。测试目标应当
 * 只属于**本次装配**：框架把它注入到返回的 `env` 快照里，`resources` 槽位从 `ctx.env.DATABASE_URL`
 * 读取（框架契约：资源只读 `ctx.env`，不读 `process.env`），因此每个实例各连各的，互不干扰。
 *
 * 隔离比较不在这里：返回的 `env.DATABASE_URL` 此时就是测试目标，比对恒等于「自比自」。
 * 防止测试清空应用数据靠的是**派生 + `_test` schema 闸门**——派生只会追加后缀，schema 闸门
 * 只放行 `*_test`，所以测试目标结构上不可能是应用目标。
 */
export function prepareTestDatabase(): ConfigEnv {
  const loaded = loadEnvironment({ mode: 'test' })

  const databaseUrl = resolveTestDatabase({ env: loaded.ENV })

  // 只注入到本次装配的 env 快照，**不改写全局 process.env.DATABASE_URL**（避免进程级串扰）
  return { ...resolveConfigEnv(), DATABASE_URL: databaseUrl }
}
