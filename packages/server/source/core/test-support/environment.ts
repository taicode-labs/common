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
 * 结算**测试**数据库目标：加载测试层 → 闸门 → 结算 → 回写 `process.env.DATABASE_URL`。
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
 *   → 回写 process.env.DATABASE_URL
 * ```
 *
 * 隔离比较不在这里：本进程读到的 `DATABASE_URL` 此时就是测试目标，比对恒等于「自比自」。
 * 防止测试清空应用数据靠的是**派生 + `_test` schema 闸门**——派生只会追加后缀，schema 闸门
 * 只放行 `*_test`，所以测试目标结构上不可能是应用目标。
 */
export function prepareTestDatabase(): ConfigEnv {
  const loaded = loadEnvironment({ mode: 'test' })

  const databaseUrl = resolveTestDatabase({ env: loaded.ENV })

  // 强制改写：之后任何读 `process.env.DATABASE_URL` 的代码都指向测试目标
  process.env.DATABASE_URL = databaseUrl

  // 快照必须在回写之后：调用方读到的 `env.DATABASE_URL` 就是测试目标
  return resolveConfigEnv()
}
