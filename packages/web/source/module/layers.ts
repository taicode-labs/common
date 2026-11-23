import { defineLayerPolicy } from '@taicode/common-base/module'

/**
 * web 的分层策略：**层顺序即依赖顺序**。
 *
 * | layer | 放什么 | 允许依赖 | 输入 |
 * | --- | --- | --- | --- |
 * | `client` | HTTP / WebSocket / 持久化等外部适配器 | 无 | `env` |
 * | `service` | MobX 状态 + 业务规则，**不依赖 React** | client / service | 无 |
 * | `react:page` | 页面 / 需要注入依赖的功能区块 | service / react:page | 无 |
 * | `react:router` | 路由表与路由守卫：把页组合成 `WebRouter` | react:page / service | 无 |
 * | `react:app` | common 内置根应用：路由出口、Suspense、error boundary；业务不直接声明 | react:router / service | 无 |
 *
 * 两条硬规则：page 不直接依赖 client（要发请求就经过 service），service 不依赖 page。
 * router 与 app 之所以能依赖 service：守卫与 Provider 都是应用级逻辑，它们需要的是业务规则，
 * 而不是再开一条直连 client 的口子——真实应用里守卫读当前用户与权限，走的就是 service。
 *
 * 没有 `store` 层——web 的状态属于 service；也没有 `log` 输入——上报走 service。
 *
 * 同层引用允许（service 组合 service、page 组合 page），装配器按依赖闭包排好构造序。
 */
export const webLayers = defineLayerPolicy({
  client: { uses: [], inputs: ['env'] },
  service: { uses: ['client', 'service'], inputs: [] },
  'react:page': { uses: ['service', 'react:page'], inputs: [] },
  'react:router': { uses: ['react:page', 'service'], inputs: [] },
  'react:app': { uses: ['react:router', 'service'], inputs: [] },
})

export type WebLayer = keyof typeof webLayers
