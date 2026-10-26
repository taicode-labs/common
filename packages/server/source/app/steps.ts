import type { ServerMode } from './types.js'

/**
 * 固定 15 步（design §4.1）——**顺序写死在数组里**。
 *
 * 模块只能往这些「既定槽位」里填实现，不得新增步骤、不得重排、不得改变 §4.1 的依赖偏序。
 */
export const STEP_ORDER = [
  'createFastify',
  'setupCompilers',
  'database.createClient',
  'createRedis',
  'initGlobalConfig',
  'initClients',
  'registerCorePlugins',
  'createServices',
  'initServices',
  'backgroundWorkers',
  'registerRouters',
  'onClose',
  'ready',
  'afterReady',
  'listen',
] as const

export type StepName = (typeof STEP_ORDER)[number]

/**
 * 各模式跳过的步骤（design §4.1 / §4.3）。
 *
 * - `test`：关后台 worker 与 ready 后动作（第 10 / 14 步）。
 * - `openapi-build`：跳过 [5,6,9,10,14,15] 与一切连库/连 Redis 的动作，但仍保留 [3,4]（10-3：
 *   P1 沿用四家现状「不跳过第 3/4 步」，跳过错步留 P2），并保留 [7,8,11] 以保证 `app.swagger()` 完整。
 */
export const SKIP_BY_MODE: Record<ServerMode, readonly StepName[]> = {
  production: [],
  test: ['backgroundWorkers', 'afterReady'],
  'openapi-build': [
    'initGlobalConfig',
    'initClients',
    'initServices',
    'backgroundWorkers',
    'afterReady',
    'listen',
  ],
}
