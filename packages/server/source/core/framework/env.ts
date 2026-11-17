import { defineValueModule } from '../runtime/layers.js'

import type { AppEnv } from '../env.js'

/**
 * `env` 模块：一个纯值模块。
 *
 * env 的加载（dotenv 分层 / 测试层 / 进程注入）由业务入口在**建图之前**完成，本工厂只负责把
 * 结算好的快照放进图里。这样 `defineApp` 的依赖闭包能按 `env` 找到它，而框架不会在
 * `startServer` 里偷偷加载 env。
 */
export function createEnvModule<Env = object>(env: AppEnv<Env>) {
  return defineValueModule('env', { name: 'env', dependencies: [], value: env })
}

export type EnvModule<Env = object> = ReturnType<typeof createEnvModule<Env>>
