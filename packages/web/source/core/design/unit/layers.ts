import { defineLayerPolicy } from '@taicode/common-base/internal/module'

/**
 * web 的分层策略：**层顺序即依赖顺序**。
 *
 * | layer | 放什么 | 允许依赖 | 输入 |
 * | --- | --- | --- | --- |
 * | `store` | 持久化与本地缓存：包一层 `platform.storage` / IndexedDB / 内存仓库 | 无 | `env` / `platform` |
 * | `client` | HTTP / WebSocket / 第三方 SDK 等外部适配器 | store | `env` / `toaster` / `platform` / `fetch` |
 * | `service` | 状态 + 业务规则，**不依赖 React** | store / client / service | `env` / `toaster` / `platform` |
 * | `react:router` | common 内置路由器：按 routes 组装路由表；组件由路由声明直接持有 | service | 无 |
 * | `react:app` | common 内置根应用：路由出口、Suspense、error boundary | react:router / service | 无 |
 *
 * 路由组件不是模块：它们通过 props 拿本节点数据、通过 `useCore()` 拿公开 core。
 * service 因此不需要为每个页面写一遍 `uses`，`uses` 只描述 store / client / service /
 * 内置装配器之间的构造顺序。
 *
 * store 与 server 的 store 层同义：页面需要的持久化能力先落成 store 模块，再由 service
 * 组合；页面只消费 service，不直接拿 store。没有 `log` 输入——上报走 service。
 *
 * 同层引用允许（service 组合 service），装配器按依赖闭包排好构造序。
 *
 * `toaster`、`env` 与 `platform` 一样是**内核注入的输入**，不是模块：它们没有状态、
 * 不需要构造顺序，也不该占用 `uses`。store / client / service 的 `create` 直接从 ctx
 * 拿到同一份实例；平台只有三样原语：`storage`（local / session / cookie）、`fetch` 与
 * `logger`。store 层用内置的 `LocalStore` / `SessionStore` / `CookieStore` 或宿主实现
 * 封装业务语义。
 *
 * `fetch` 是 `platform.fetch` 的快捷输入，只给 client 层：client 是业务的请求边界，
 * 生成 SDK / 第三方 client 一律用它构造，避免回落到 `globalThis.fetch`。
 */
export const layers = defineLayerPolicy({
  store: { uses: [], inputs: ['env', 'platform'] },
  client: { uses: ['store'], inputs: ['env', 'toaster', 'platform', 'fetch'] },
  service: { uses: ['store', 'client', 'service'], inputs: ['env', 'toaster', 'platform'] },
  'react:router': { uses: ['service'], inputs: [] },
  'react:app': { uses: ['react:router', 'service'], inputs: [] },
})

export type AppLayer = keyof typeof layers
