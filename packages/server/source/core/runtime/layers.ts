import { bindLayers, defineLayers } from '@taicode/common-base/app'

import type { AppLogger, BoundModuleFactories } from '@taicode/common-base/app'

/**
 * server 的标准分层。
 *
 * - `env` 只被 `store` / `config` 消费；`client` / `service` 在类型上就拿不到 env；
 * - `service` 的 `dependsOn` 包含自身：service 之间允许互相依赖，但不推荐。
 */
export const serverLayers = defineLayers({
  env: { dependsOn: [], inputs: [] },
  store: { dependsOn: ['env'], inputs: ['log'] },
  config: { dependsOn: ['env', 'store'], inputs: ['log'] },
  client: { dependsOn: ['store', 'config'], inputs: ['log'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})

/** 绑定 `serverLayers` 的模块工厂：模块定义处只写 layer 名 */
type ServerModuleFactories = BoundModuleFactories<typeof serverLayers.rules, { readonly log: AppLogger }>

const factories: ServerModuleFactories = bindLayers(serverLayers)

export const defineModule: ServerModuleFactories['defineModule'] = factories.defineModule
export const defineValueModule: ServerModuleFactories['defineValueModule'] = factories.defineValueModule
