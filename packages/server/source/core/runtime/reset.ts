import { assertCleanableEnvironment } from '../env.js'
import { cleanServerUnits } from './lifecycle.js'
import { loadTestData } from '../test-support/testdata.js'
import { getConfigRefresh, runFrameworkCleanups } from './context.js'
import { runReadyTasks } from './steps.js'

import type { AppEnv } from './types.js'
import type { RuntimeBootContext, ShutdownUnits } from './steps.js'
import type { TestDataContext, TestDataUnit } from '../test-support/testdata.js'

/**
 * **运行时复位**：把一次已完成的装配恢复到基线。
 *
 * 只依赖运行时上下文，不碰 `app`——测试入口（`createTestServer.reset()`）与未来的
 * worker / CLI 复位可以共用这一套顺序：
 *
 * ```
 * 闸门 → 单元 clean（stores → clients → services）→ 框架自有清理
 *      → 重放启动期基线 → 重放 testdata → 重跑 config
 * ```
 *
 * 顺序不可换：清库必须在基线重放之前；testdata 必须在 config 重跑之前（配置从数据派生）。
 * 失败冒泡——没回到基线就不该让调用方继续。
 */
export interface ResetRuntimeParams<Stores, Config, Clients, Services, Env> {
  readonly ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>
  readonly env: AppEnv<Env>
  readonly units: ShutdownUnits
  readonly testData: readonly TestDataUnit<Stores, Env, Config, Clients, Services>[]
  readonly testDataCtx: TestDataContext<Stores, Env, Config, Clients, Services>
}

export async function resetRuntime<Stores, Config, Clients, Services, Env>(params: ResetRuntimeParams<Stores, Config, Clients, Services, Env>): Promise<void> {
  const { ctx, env, units, testData, testDataCtx } = params

  // 1. 闸门先于一切：非可清理环境下连 `clean()` 都不该跑
  assertCleanableEnvironment(env.ENV)

  // 2. 清数据：stores → clients → services（顺序由 boot 层编排）
  await cleanServerUnits({ service: ctx.service, log: ctx.log, stores: units.stores, clients: units.clients, services: units.services })

  // 2b. 框架自有状态（限流计数）不在槽位里，`cleanServerUnits` 扫不到；由预设登记、这里执行。
  //     放在单元清理之后：两边都归零才算回基线。
  await runFrameworkCleanups(ctx)

  // 3. 重放启动期基线任务（如权限操作目录自注册）：它们写在会被 TRUNCATE 的表里，
  //    不重放就等于复位后所有操作都没注册（一律 Deny）。与装配期同一条路径。
  await runReadyTasks(ctx)

  // 4. 重放 testdata/：实例不变，脚本写的就是被测服务读的那份连接
  await loadTestData({ ctx: testDataCtx, units: testData, service: ctx.service })

  // 5. 配置从数据派生：数据复位后必须刷新，否则下一条用例读到旧配置。
  //    这是框架内部节拍的一次显式触发，不对业务暴露「手动刷新」入口。
  await getConfigRefresh(ctx).refresh()
}
