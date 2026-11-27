import { useSyncExternalStore } from 'react'

import type { StateSource } from './service-store.js'

/**
 * 订阅状态源的状态快照。
 *
 * 参数由调用方传入（路由节点 props、`useCore().services` 或组件自己创建的实例），
 * 没有容器查找。任何实现了 stable `subscribe` / `snapshot` 的对象都可以订阅：
 * `ServiceStore` 的子类、`CacheApi`，或业务自己写的最小实现。
 *
 * 服务端渲染时传入第三方的初始快照（取自 dehydrated 数据），否则 React 会警告缺少
 * `getServerSnapshot`。
 */
export function useServiceState<State>(source: StateSource<State>, getServerSnapshot?: () => State): State {
  return useSyncExternalStore(source.subscribe, source.snapshot, getServerSnapshot)
}