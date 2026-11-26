import { useSyncExternalStore } from 'react'

/** service 侧实现这两个成员即可被组件订阅；两个方法都必须是稳定引用 */
export interface ServiceStore<State> {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => State
}

/**
 * 订阅 service 的状态快照。
 *
 * 参数由调用方传入（路由节点 props、`useWebCore().services` 或组件自己创建的实例），
 * 没有容器查找。
 * `subscribe` / `snapshot` 需要是稳定引用（类字段箭头函数，或在 create 里 bind），
 * 否则每次渲染都会退订重订。
 */
export function useServiceState<State>(service: ServiceStore<State>): State {
  return useSyncExternalStore(service.subscribe, service.snapshot)
}
