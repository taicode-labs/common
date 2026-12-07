import { catchIt } from '@taicode/common-base'

import { ServiceStore } from '../state/index.js'
import { SigninService } from './signin.js'

import type { AuthSigninOptions } from './signin.js'
import type {
  WebAuthAuthorizeOptions,
  WebAuthCheck,
  WebAuthDecision,
  WebAuthEffect,
  WebAuthMode,
  WebAuthPermission,
  WebAuthPermissionKey,
  WebAuthRequirement,
  WebAuthService,
  WebAuthState,
  WebSigninService,
} from './index.js'

/**
 * auth service 的通用状态实现。
 *
 * 一次加载同时替换当前用户与接口权限快照，保证登录态和菜单/按钮判定来自同一时刻。
 * 业务可以继承本类补充 `signIn` / `signOut` / OAuth 等应用动作，也可以直接实现
 * `WebAuthService` 契约后交给 `defineWeb({ auth })`。
 *
 * 前端权限只决定界面显示，真正的接口拦截仍由服务端 auth 完成。
 */
export type AuthKey = WebAuthPermissionKey
export type AuthRequirement = WebAuthRequirement
export type AuthMode = WebAuthMode
export type AuthEffect = WebAuthEffect
export type AuthPermission = WebAuthPermission
export type AuthState<User = unknown> = WebAuthState<User>

export interface AuthSnapshot<User = unknown> {
  readonly user: User | null
  readonly permissions: readonly AuthPermission[]
}

export type AuthSnapshotLoader<User = unknown> = () => Promise<AuthSnapshot<User>>

export type AuthOptions<User = unknown> = {
  readonly loader: AuthSnapshotLoader<User>
  /** 快照有效期，默认 5 分钟 */
  readonly ttlMs?: number
  /** 可选登录流程；成功后 auth 会强制刷新用户与权限快照 */
  readonly signin?: AuthSigninOptions
}

const DEFAULT_TTL_MS = 5 * 60_000

function initialAuthState<User>(version = 0): AuthState<User> {
  return {
    ready: false,
    loading: false,
    user: null,
    authenticated: false,
    size: 0,
    version,
  }
}

/** 拼接权限键，与 account 的匹配规则一致 */
export function createAuthKey(service: string, operationId: string): string {
  return `${service}:${operationId}`
}

export function authRequirementKey(requirement: string | AuthKey): string {
  return typeof requirement === 'string'
    ? requirement
    : createAuthKey(requirement.service, requirement.operationId)
}

export function normalizeAuthRequirements(requirement: AuthRequirement): readonly string[] {
  const requirements = typeof requirement === 'string' || !Array.isArray(requirement)
    ? [requirement as string | AuthKey]
    : requirement
  return requirements.map(authRequirementKey)
}

export class AuthService<User = unknown> extends ServiceStore<AuthState<User>> implements WebAuthService<User> {

  private readonly loader: AuthSnapshotLoader<User>

  private readonly ttlMs: number

  private readonly signinService: SigninService | null

  private expiresAt = 0

  private inFlight: Promise<void> | null = null

  /** 重置代数：登出或切换用户后用于丢弃迟到的响应 */
  private generation = 0

  /** 允许项索引；替换整个 Map 表示一次权限快照更新 */
  private effects = new Map<string, AuthEffect>()

  private state: AuthState<User> = initialAuthState()

  constructor(options: AuthOptions<User>) {
    super()
    this.loader = options.loader
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
    this.signinService = options.signin === undefined
      ? null
      : new SigninService({
          applySignin: options.signin.applySignin,
          checkStatus: options.signin.checkStatus,
          ...(options.signin.onCancel === undefined ? {} : { onCancel: options.signin.onCancel }),
          onSuccess: async (token) => {
            await options.signin?.onSuccess?.(token)
            await this.refresh()
          },
        }, options.signin)
  }

  protected build(): AuthState<User> {
    return this.state
  }

  public get ready(): boolean {
    return this.state.ready
  }

  public get loading(): boolean {
    return this.state.loading
  }

  public get user(): User | null {
    return this.state.user
  }

  public get authenticated(): boolean {
    return this.state.authenticated
  }

  public get signin(): WebSigninService | null {
    return this.signinService
  }

  public get size(): number {
    return this.state.size
  }

  /**
   * 查询单个操作的权限效果。
   * @returns 'Allow' | 'AllowWithApiKey' | 'Deny'；尚未加载完成时返回 null
   */
  public effect(service: string, operationId: string): AuthEffect | null {
    if (!this.ready) return null
    return this.effects.get(createAuthKey(service, operationId)) ?? 'Deny'
  }

  /**
   * 是否允许该操作。
   * AllowWithApiKey 同样视为允许，它表示需要携带 API Key 调用。
   */
  public can(service: string, operationId: string): boolean {
    const effect = this.effect(service, operationId)
    return effect === 'Allow' || effect === 'AllowWithApiKey'
  }

  public canKey(key: string): boolean {
    if (!this.ready) return false
    const effect = this.effects.get(key)
    return effect === 'Allow' || effect === 'AllowWithApiKey'
  }

  public allows(requirement: AuthRequirement, mode: AuthMode = 'all'): boolean {
    if (!this.ready) return false

    const keys = normalizeAuthRequirements(requirement)
    if (keys.length === 0) return mode === 'all'
    return mode === 'any'
      ? keys.some(key => this.canKey(key))
      : keys.every(key => this.canKey(key))
  }

  /**
   * 把“是否需要登录、是否具备权限”的判断统一收在 auth service 内。
   * 路由守卫只负责把结果映射成重定向，菜单和组件也只消费 service 的判定。
   */
  public async authorize(request: WebAuthCheck, options: WebAuthAuthorizeOptions = {}): Promise<WebAuthDecision> {
    const declared = request.requirement
    const requirement = Array.isArray(declared) && declared.length === 0 ? undefined : declared
    if (request.requiresAuth !== true && requirement === undefined) return 'allowed'

    if (options.refresh === true) {
      await this.refresh()
    } else {
      await this.load()
    }

    if (request.requiresAuth === true && !this.authenticated) return 'unauthenticated'
    if (requirement !== undefined && !this.allows(requirement, request.mode)) return 'denied'
    return 'allowed'
  }

  public needsApiKey(service: string, operationId: string): boolean {
    return this.effect(service, operationId) === 'AllowWithApiKey'
  }

  public isDenied(service: string, operationId: string): boolean {
    return this.effect(service, operationId) === 'Deny'
  }

  /**
   * 该服务下是否存在任意一个被允许的操作。
   * 用于「管理控制台」这类聚合入口，避免出现能进后台但什么都干不了的入口。
   */
  public canAnyInService(service: string): boolean {
    if (!this.ready) return false

    const prefix = `${service}:`
    for (const [key, effect] of this.effects) {
      if (key.startsWith(prefix) && (effect === 'Allow' || effect === 'AllowWithApiKey')) {
        return true
      }
    }
    return false
  }

  public canAny(keys: readonly AuthKey[]): boolean {
    return this.allows(keys, 'any')
  }

  public canAll(keys: readonly AuthKey[]): boolean {
    return this.allows(keys, 'all')
  }

  /**
   * 加载登录态与权限快照。
   * 命中有效期内的缓存或已有在途请求时直接复用，因此可以在守卫里放心调用。
   */
  public async load(force: boolean = false): Promise<void> {
    if (this.signinService !== null && !this.signinService.ready) {
      await this.signinService.init()
    }
    if (!force && this.ready && this.expiresAt > Date.now()) return
    if (this.inFlight !== null) {
      await this.inFlight
      return
    }

    const task = this.fetch(this.generation)
    this.inFlight = task

    await task

    if (this.inFlight === task) {
      this.inFlight = null
    }
  }

  public async refresh(): Promise<void> {
    await this.load(true)
  }

  public reset(): void {
    this.generation++
    this.inFlight = null
    this.effects = new Map()
    this.expiresAt = 0
    this.signinService?.reset()
    this.commit(initialAuthState(this.state.version + 1))
  }

  public override dispose(): void {
    this.signinService?.dispose()
    super.dispose()
  }

  private commit(state: AuthState<User>): void {
    this.state = state
    this.emit()
  }

  private async fetch(generation: number): Promise<void> {
    this.commit({ ...this.state, loading: true })

    const result = await catchIt(() => this.loader())

    // reset() 之后迟到的响应整体作废，避免旧用户覆盖新会话。
    if (generation !== this.generation) return

    // 加载失败不覆盖已有结果：宁可沿用旧快照，也不要让界面整片消失。
    if (!result.isError()) {
      const { user, permissions } = result.value
      this.effects = new Map(permissions.map((item): [string, AuthEffect] => [
        createAuthKey(item.service, item.operationId),
        item.effect,
      ]))
      this.expiresAt = Date.now() + this.ttlMs
      this.commit({
        ready: true,
        loading: false,
        user,
        authenticated: user !== null,
        size: this.effects.size,
        version: this.state.version + 1,
      })
      return
    }

    this.commit({ ...this.state, loading: false })
  }
}
