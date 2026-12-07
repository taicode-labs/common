import type { StateSource } from './service-store.js'

/**
 * 权限上下文的最小内核契约。
 *
 * 具体加载器与权限快照实现由 `services/access-control` 提供；core 只依赖这组能力，
 * 因此路由守卫、React context、菜单等消费方共享同一个实例，又不会把业务状态机耦合进内核。
 */
export interface WebAccessKey {
  readonly service: string
  readonly operationId: string
}

export type WebAccessRequirement = string | WebAccessKey | readonly (string | WebAccessKey)[]

export type WebAccessMode = 'all' | 'any'

export interface WebAccessState {
  readonly inited: boolean
  readonly loading: boolean
  readonly size: number
  readonly version: number
}

export interface WebAccessControl extends StateSource<WebAccessState> {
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
  allows(requirement: WebAccessRequirement, mode?: WebAccessMode): boolean
}
