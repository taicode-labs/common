import type { StateSource } from './service-store.js'

/**
 * auth service 的最小内核契约。
 *
 * auth service 负责提供当前用户的接口能力（权限快照）；core 只依赖这组能力，因此路由
 * 守卫、React context、菜单与组件共享同一个实例，又不会把具体鉴权实现耦合进内核。
 */
export interface WebAuthKey {
  readonly service: string
  readonly operationId: string
}

export type WebAuthRequirement = string | WebAuthKey | readonly (string | WebAuthKey)[]

export type WebAuthMode = 'all' | 'any'

export interface WebAuthState {
  readonly inited: boolean
  readonly loading: boolean
  readonly size: number
  readonly version: number
}

export interface WebAuthService extends StateSource<WebAuthState> {
  /** 是否已完成过一次成功加载 */
  readonly inited: boolean
  /** 是否正在加载 */
  readonly loading: boolean
  /** 加载快照；默认复用 TTL 缓存并发请求 */
  load(force?: boolean): Promise<void>
  /** 强制刷新快照 */
  refresh(): Promise<void>
  /** 清空快照；登录用户切换或退出时调用 */
  reset(): void
  /** 按完整键判断单项权限 */
  can(service: string, operationId: string): boolean
  /** 判断一项或多项权限 */
  allows(requirement: WebAuthRequirement, mode?: WebAuthMode): boolean
}
