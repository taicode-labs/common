import { defineLayerPolicy } from '@taicode/common-base/internal/module'

/**
 * server 的分层策略：**一份策略，类型层与运行期同源**。
 *
 * `unit/define.ts` 的 `ModuleUses` 用单元类型表达同一张表（编译期），这份策略按层名表达，
 * 交给 `@taicode/common-base/internal/module` 的模块图内核做装配期复核。声明序即依赖序：`uses` 里的
 * 层必须声明在本层之前，含自身表示允许同层引用（同层另有「只能引用更早声明」的约束）。
 *
 * `inputs` 是每层 `create(ctx)` 里的**环境输入**：store / config 能读 `env`，client / service
 * 不能。依赖视图（`stores` / `configs` / `clients` / `services`）不在这里，它们由模块自己的
 * `uses` 决定。
 */
export const serverLayers = defineLayerPolicy({
  store: { uses: [], inputs: ['log', 'env'] },
  config: { uses: ['store'], inputs: ['log', 'env'], },
  client: { uses: ['store', 'config'], inputs: ['log'] },
  service: { uses: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})
