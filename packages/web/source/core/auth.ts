import type { StateSource } from './service-store.js'

/**
 * Web 应用的 auth 契约。
 *
 * auth service 是客户端登录态、当前用户与接口权限的唯一来源。core 只依赖这组最小能力，
 * 登录方式、用户模型、令牌存储和权限接口都由具体应用实现；路由、shell、菜单与组件
 * 共享同一个实例。
 */
export interface WebAuthPermissionKey {
  readonly service: string
  readonly operationId: string
}

export type WebAuthRequirement = string | WebAuthPermissionKey | readonly (string | WebAuthPermissionKey)[]

export type WebAuthMode = 'all' | 'any'

/** 与服务端 PermissionEffect 一致 */
export type WebAuthEffect = 'Allow' | 'Deny' | 'AllowWithApiKey'

export interface WebAuthPermission extends WebAuthPermissionKey {
  readonly effect: WebAuthEffect
}

/** 供 `useServiceState` 订阅的只读快照 */
export interface WebAuthState<User = unknown> {
  /** 是否已完成过一次加载；匿名结果同样算已就绪 */
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
  readonly size: number
  readonly version: number
}

export interface WebAuthService<User = unknown> extends StateSource<WebAuthState<User>> {
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
  /** 加载登录态与权限快照；默认复用 TTL 缓存和并发请求 */
  load(force?: boolean): Promise<void>
  /** 强制刷新登录态与权限快照 */
  refresh(): Promise<void>
  /** 清空当前用户与权限；登录用户切换或退出时调用 */
  reset(): void
  /** 按完整键判断单项权限 */
  can(service: string, operationId: string): boolean
  /** 判断一项或多项权限 */
  allows(requirement: WebAuthRequirement, mode?: WebAuthMode): boolean
}
