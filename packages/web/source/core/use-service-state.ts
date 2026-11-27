import { useSyncExternalStore } from 'react'

import type { StateSource } from './service-store.js'

/**
 * 订阅状态源的状态快照。
 *
 * 参数由调用方传入（路由节点 props、`useCore().services` 或组件自己创建的实例），
 * 没有容器查找。任何实现了 stable `subscribe` / `snapshot` 的对象都可以订阅：
 * `ServiceStore` 的子类、`CacheApi`，或业务自己写的最小实现。
 *
 * 服务端渲染时 React 要求提供 `getServerSnapshot`，否则直接抛错。没有显式传入时退回
 * 当前实例的快照：SSR 期间实例只被这次请求使用，快照就是初始状态；需要和客户端
 * dehydrated 数据对齐时再显式传入。
 */
export function useServiceState<State>(source: StateSource<State>, getServerSnapshot?: () => State): State {
  return useSyncExternalStore(source.subscribe, source.snapshot, getServerSnapshot ?? source.snapshot)
}