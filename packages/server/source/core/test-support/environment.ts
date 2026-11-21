import { assertCleanableEnvironment, loadEnvironment } from '../design/env/index.js'
import { assertTestDatabaseSchema } from './database.js'

import type { ConfigEnv } from '../design/env/index.js'

/**
 * 结算**测试** env：加载测试层 → 环境闸门 → schema 闸门。
 *
 * `createTestServer` 内部走这里；**工具进程与直连工厂的单测也走这里**（`scripts/test.js`
 * 在 `prisma db push` 之前、应用侧的 `createTestDb()` 在连接之前）。导出的是**一个组装好的
 * 步骤**：调用方无法挑着跑、也改不了顺序；单独的闸门函数仍然不导出。
 *
 * 顺序（固定，不开放重排）：
 * ```
 * 加载 .env.dev < .env < .env.local < .env.test < .env.test.local（ENV 未给时兜底 test）
 *   → 环境闸门（ENV 必须可清理）
 *   → schema 闸门（DATABASE_URL 必须存在且以 _test 结尾）
 * ```
 *
 * **测试连接串只来自 env 文件**：`.env.test`（可提交）声明测试库的 `DATABASE_URL`，
 * `.env.test.local` 做本机覆盖。这里不派生、不读第二个变量，加载完只做校验。
 *
 * **不写回 `process.env`**：返回的是 `loadEnvironment` 结算出的快照；框架把它作为本次装配
 * 的 `ctx.env`，`resources` 槽位只读 `ctx.env`（框架契约：资源不读 `process.env`），因此
 * 并行装配的多个测试实例各连各的。
 */
export function prepareTestDatabase(): ConfigEnv {
  const loaded = loadEnvironment({ mode: 'test' })

  assertCleanableEnvironment(loaded.ENV)
  assertTestDatabaseSchema(loaded.DATABASE_URL)

  return loaded
}