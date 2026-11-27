import { defineLayerPolicy } from '@taicode/common-base/module'

/**
 * web 的分层策略：**层顺序即依赖顺序**。
 *
 * | layer | 放什么 | 允许依赖 | 输入 |
 * | --- | --- | --- | --- |
 * | `client` | HTTP / WebSocket / 持久化等外部适配器 | 无 | `env` / `toaster` / `platform` |
 * | `service` | 状态 + 业务规则，**不依赖 React** | client / service | `toaster` / `platform` |
 * | `react:router` | common 内置路由器：按 routes 组装路由表；组件由路由声明直接持有 | service | 无 |
 * | `react:app` | common 内置根应用：路由出口、Suspense、error boundary | react:router / service | 无 |
 *
 * 路由组件不是模块：它们通过 props 拿本节点数据、通过 `useCore()` 拿完整 core。
 * service 因此不需要为每个页面写一遍 `uses`，`uses` 只描述 client / service / 内置装配器
 * 之间的构造顺序。
 *
 * 没有 `store` 层——web 的状态属于 service；也没有 `log` 输入——上报走 service。
 *
 * 同层引用允许（service 组合 service），装配器按依赖闭包排好构造序。
 *
 * `toaster`、`env` 与 `platform` 一样是**内核注入的输入**，不是模块：它们没有状态、
 * 不需要构造顺序，也不该占用 `uses`。client / service 的 `create` 直接从 ctx 拿到同一份
 * 实例；`platform.store` 是持久化的统一入口，因此不需要单独的 store 层。
 */
export const webLayers = defineLayerPolicy({
  client: { uses: [], inputs: ['env', 'toaster', 'platform'] },
  service: { uses: ['client', 'service'], inputs: ['toaster', 'platform'] },
  'react:router': { uses: ['service'], inputs: [] },
  'react:app': { uses: ['react:router', 'service'], inputs: [] },
})

export type WebLayer = keyof typeof webLayers
