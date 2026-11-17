import { defineValueModule } from '@taicode/common-base/app'

import { serverLayers } from './layers.js'

import type { AppEnv } from './types.js'

/**
 * 把入口结算好的 env 快照登记为标准模块。
 *
 * env 必须早于 start 确定（`createFastify(env)` 也要用它），所以这里是**值模块**：
 * 不读 `process.env`，测试装配传入的快照因此彼此隔离。
 */
export function createEnvModule<Env>(env: AppEnv<Env>) {
  return defineValueModule(serverLayers, 'env', { name: 'env', dependencies: [], value: env })
}
