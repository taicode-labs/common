import type { StateSource } from '../state/index.js'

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

export type WebSigninStatus = 'Pending' | 'Finished' | 'Expired' | 'Cancelled'

export type WebSigninDialogStatus = 'idle' | 'opening' | 'waiting' | 'success' | 'error' | 'cancelled' | 'expired'

export interface WebSigninTicket {
  readonly ticket: string
  /** 登录页 URL，由申请票据接口下发 */
  readonly signinUrl: string
  readonly expiredTime: string | Date
}

export interface WebSigninCheck {
  readonly status: WebSigninStatus
  /** 认证成功后的令牌，仅在 Finished 时存在 */
  readonly token?: string
}

/** 登录票据流程的只读快照 */
export interface WebSigninState {
  readonly ready: boolean
  readonly dialogStatus: WebSigninDialogStatus
  readonly errorMessage: string
  readonly ticket: WebSigninTicket | null
  readonly check: WebSigninCheck | null
  readonly pollCount: number
  readonly lastCheckedAt: number | null
  readonly nextCheckAt: number | null
  readonly lastCheckError: string
}

/**
 * auth service 的可选登录能力。
 *
 * 登录方式由具体 auth service 决定；公共登录组件只依赖这组票据流程能力，
 * 不再单独维护 Provider 级登录状态。
 */
export interface WebSigninService extends StateSource<WebSigninState> {
  readonly ready: boolean
  readonly signinUrl: string | null
  readonly isDialogOpen: boolean
  /** 恢复持久化票据并初始化登录流程；重复调用无副作用 */
  init(): Promise<void>
  /** 发起登录，返回需要打开的登录页地址 */
  start(): Promise<string | null>
  /** 关闭弹窗，保留票据状态 */
  closeDialog(): Promise<void>
  /** 取消登录流程并清空票据 */
  cancel(): Promise<void>
}

export interface WebAuthService<User = unknown> extends StateSource<WebAuthState<User>> {
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
  /** 配置登录流程时由 auth service 持有；没有票据登录的认证方式可以为空 */
  readonly signin?: WebSigninService | null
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
  /**
   * 统一处理登录态与权限要求。
   *
   * 路由守卫、菜单和组件都通过同一个 auth service 得到决定，避免各自解释
   * `authenticated` / `allows` 的先后顺序与加载策略。
   */
  authorize(request: WebAuthCheck, options?: WebAuthAuthorizeOptions): Promise<WebAuthDecision>
}

/** 一次登录态 / 权限检查；省略两项表示公开资源，不需要加载快照 */
export interface WebAuthCheck {
  readonly requiresAuth?: boolean
  readonly requirement?: WebAuthRequirement
  readonly mode?: WebAuthMode
}

export interface WebAuthAuthorizeOptions {
  /** 忽略缓存强制刷新权限快照 */
  readonly refresh?: boolean
}

export type WebAuthDecision = 'allowed' | 'unauthenticated' | 'denied'

export {
  AuthService,
  authRequirementKey,
  createAuthKey,
  normalizeAuthRequirements,
} from './service.js'
export type {
  AuthEffect,
  AuthKey,
  AuthMode,
  AuthOptions,
  AuthPermission,
  AuthRequirement,
  AuthSnapshot,
  AuthSnapshotLoader,
  AuthState,
} from './service.js'

export { SigninService } from './signin.js'
export type {
  ApplySigninResult,
  AuthSigninOptions,
  CheckStatusResult,
  SigninApi,
  SigninApiError,
  SigninDialogStatus,
  SigninServiceConfig,
  SigninState,
  SigninStatus,
} from './signin.js'

export { useAuth, useOptionalAuth } from './context.js'
export { useOptionalPermissions, usePermission, usePermissions } from './use-permission.js'
export type {
  OptionalPermissionChecker,
  PermissionChecker,
  PermissionResult,
  UsePermissionOptions,
  UsePermissionsOptions,
} from './use-permission.js'
export { PermissionGuard } from './permission-guard.js'
export type { PermissionGuardProps } from './permission-guard.js'
