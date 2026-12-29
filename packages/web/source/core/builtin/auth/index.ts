import type { StateSource } from '../state/index.js'

/**
 * Web 应用的 auth 契约。
 *
 * auth service 是客户端登录态、当前用户与接口权限的唯一来源。core 只依赖这组最小能力，
 * 登录方式、用户模型、令牌存储和权限接口都由具体应用实现；路由、shell、菜单与组件
 * 共享同一个实例。
 */

/** 权限键：`service:operationId`，与 account 的操作标识一一对应 */
export type OperationKey = `${string}:${string}`

/**
 * 一个可授权的操作。操作身份**必须**同时包含 `service` 与 `operationId`：
 * 不同服务可能定义同名 operationId，只传 operationId 无法定位具体接口。
 */
export interface Operation {
  readonly service: string
  readonly operationId: string
}

/**
 * 统一的界面权限表达式。
 *
 * - `'public'`：公开资源，不需要登录；
 * - `'authenticated'`：登录即可访问；
 * - `OperationKey`：需要该操作被 `Allow`；
 * - `readonly Access[]`：全部满足（AND）；
 * - `{ anyOf }`：满足任意一项（OR）。
 *
 * 路由、菜单与 `<PermissionGuard>` 共用同一种表达式，判定只发生在 auth service 内。
 */
export type Access =
  | 'public'
  | 'authenticated'
  | OperationKey
  | readonly Access[]
  | { readonly anyOf: readonly Access[] }

/** 与服务端 PermissionEffect 一致 */
export type AuthEffect = 'Allow' | 'Deny' | 'AllowWithApiKey'

export interface AuthPermission extends Operation {
  readonly effect: AuthEffect
}

/** 供 `useServiceState` 订阅的只读快照 */
export interface AuthState<User = unknown> {
  /** 是否已完成过一次加载；匿名结果同样算已就绪 */
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
}

export type SigninStatus = 'Pending' | 'Finished' | 'Expired' | 'Cancelled'

export type SigninDialogStatus = 'idle' | 'opening' | 'waiting' | 'success' | 'error' | 'cancelled' | 'expired'

export interface SigninTicket {
  readonly ticket: string
  /** 登录页 URL，由申请票据接口下发 */
  readonly signinUrl: string
  readonly expiredTime: string | Date
}

export interface SigninCheckResult {
  readonly status: SigninStatus
  /** 认证成功后的令牌，仅在 Finished 时存在 */
  readonly token?: string
}

/** 登录票据流程的只读快照 */
export interface SigninState {
  readonly ready: boolean
  readonly dialogStatus: SigninDialogStatus
  readonly errorMessage: string
  readonly ticket: SigninTicket | null
  readonly check: SigninCheckResult | null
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
export interface SigninService extends StateSource<SigninState> {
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

export interface AuthService<User = unknown> extends StateSource<AuthState<User>> {
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
  /**
   * 当前用户是否应看到该应用的管理后台入口。
   *
   * 由各应用 auth service 根据自身权限模型决定；public 组件只消费这个结果。
   */
  readonly hasManagePermission?: boolean
  /** 配置登录流程时由 auth service 持有；没有票据登录的认证方式可以为空 */
  readonly signin?: SigninService | null
  /** 加载登录态与权限快照；默认复用 TTL 缓存和并发请求 */
  load(force?: boolean): Promise<void>
  /** 强制刷新登录态与权限快照 */
  refresh(): Promise<void>
  /** 清空当前用户与权限；登录用户切换或退出时调用 */
  reset(): void
  /** 同步判断权限表达式；快照未就绪时只有 `'public'` 为真 */
  allows(access: Access): boolean
  /** 是否拥有任意一个规范化操作键（`service:operationId`） */
  allowsAny(operations: readonly OperationKey[]): boolean
  /**
   * 统一处理登录态与权限：先按需加载快照，再返回决定。
   *
   * 路由守卫、菜单和组件都通过同一个 auth service 得到决定，避免各自解释登录态
   * 与权限的先后顺序和加载策略。
   */
  authorize(access: Access): Promise<AuthDecision>
}

export type AuthDecision = 'allowed' | 'unauthenticated' | 'denied'

export { DefaultAuthService, createAuthKey } from './service.js'
export type {
  AuthSnapshot,
  AuthSnapshotLoader,
  DefaultAuthServiceOptions,
} from './service.js'

export type {
  AuthSigninOptions,
  SigninApi,
  SigninApiError,
  SigninServiceOptions,
} from './signin.js'

export { useAuth, useOptionalAuth } from './context.js'
export { useOptionalPermissions, usePermissions } from './use-permission.js'
export type {
  OptionalPermissions,
  Permissions,
  UsePermissionsOptions,
} from './use-permission.js'
export { PermissionGuard } from './permission-guard.js'
export type { PermissionGuardProps } from './permission-guard.js'
