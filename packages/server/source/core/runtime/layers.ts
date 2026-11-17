import { bindLayers, defineLayers } from '@taicode/common-base/app'

import type { BoundModuleFactories } from '@taicode/common-base/app'
import type { ServerIdentity } from '../identity.js'
import type { LoggerLike } from '../logger.js'

/**
 * server 的标准分层。
 *
 * 业务层：
 * - `env` 只被 `store` / `config` / `fastify` 消费；`client` / `service` 在类型上就拿不到 env；
 * - `service` 的 `dependsOn` 包含自身：service 之间允许互相依赖，但不推荐。
 *
 * HTTP 层按「宿主 + 角色」拆开，都是普通 Module：
 * - `fastify`：创建 Fastify 实例（不注册任何东西）；
 * - `fastify:plugin`：在宿主上装插件（core、标准插件）；
 * - `fastify:router`：在宿主上注册路由（系统路由、业务路由）。
 *
 * 路由只依赖「已经装好的最后一个 HTTP 模块」（其 value 带 `fastify` 字段），
 * 因此业务不需要知道插件顺序。
 */
export type ServerInputs = {
  readonly identity: ServerIdentity
}

export const serverLayers = defineLayers<ServerInputs>()({
  env: { dependsOn: [], inputs: [] },
  store: { dependsOn: ['env'], inputs: ['log'] },
  config: { dependsOn: ['env', 'store'], inputs: ['log'] },
  client: { dependsOn: ['store', 'config'], inputs: ['log'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'], inputs: ['log'] },
  fastify: { dependsOn: ['env'], inputs: ['log'] },
  // core 需要 env 注册 cookie（domain / 名在请求期从 config 活视图读，环境标记只在装配期用）
  'fastify:plugin': { dependsOn: ['env', 'fastify', 'config', 'client', 'service', 'fastify:plugin'], inputs: ['log', 'identity'] },
  'fastify:router': { dependsOn: ['fastify', 'fastify:plugin', 'config', 'client', 'service'], inputs: ['log', 'identity'] },
})

/** 绑定 `serverLayers` 的模块工厂：模块定义处只写 layer 名 */
type ServerModuleFactories = BoundModuleFactories<
  typeof serverLayers.rules,
  { readonly log: LoggerLike } & ServerInputs
>

const factories: ServerModuleFactories = bindLayers(serverLayers)

export const defineModule: ServerModuleFactories['defineModule'] = factories.defineModule
export const defineValueModule: ServerModuleFactories['defineValueModule'] = factories.defineValueModule
