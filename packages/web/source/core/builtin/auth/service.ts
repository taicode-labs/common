import { catchIt } from '@taicode/common-base'

import { StatefulService } from '../state/index.js'
import { DefaultSigninService } from './signin.js'

import type { AuthSigninOptions } from './signin.js'
import type {
  Access,
  AuthDecision,
  AuthEffect,
  AuthPermission,
  AuthService,
  AuthSnapshot,
  AuthState,
  OperationKey,
  SigninService,
} from './index.js'

/**
 * auth service 的通用状态实现。
 *
 * 一次加载同时替换当前用户与接口权限快照，保证登录态和菜单/按钮判定来自同一时刻。
 * 业务可以继承本类补充 `signIn` / `signOut` / OAuth 等应用动作，也可以直接实现
 * `AuthService` 契约，再通过 `defineApp({ modules: { auth } })` 登记。
 *
 * 前端权限只决定界面显示，真正的接口拦截仍由服务端 auth 完成。
 */

export type AuthSnapshotLoader<User = unknown> = () => Promise<AuthSnapshot<User>>

export type DefaultAuthServiceOptions<User = unknown> = {
  readonly loader: AuthSnapshotLoader<User>
  /** 只撤销远端会话；本地状态清理由 signOut 的 finally 统一完成 */
  readonly revokeSession?: () => Promise<void>
  /** 快照有效期，默认 5 分钟 */
  readonly ttlMs?: number
  /** 可选登录流程；成功后 auth 会强制刷新用户与权限快照 */
  readonly signin?: AuthSigninOptions
}

const DEFAULT_TTL_MS = 5 * 60_000

function initialAuthState<User>(): AuthState<User> {
  return {
    ready: false,
    loading: false,
    user: null,
    authenticated: false,
  }
}

/** 拼接权限键，与 account 的匹配规则一致 */
export function createAuthKey(service: string, operationId: string): OperationKey {
  return `${service}:${operationId}`
}

/**
 * `operationId` 中独立的 `Any` 段，表示该操作可作用于任意用户/组织数据。
 * `queryAnything`、`querySelfUser` 这类普通单词或 `Self` 操作不命中。
 */
const ANY_DATA_OPERATION_SEGMENT = /(?:^|[a-z0-9])Any(?:[A-Z]|$)/

export class DefaultAuthService<User = unknown> extends StatefulService<AuthState<User>> implements AuthService<User> {

  private readonly loader: AuthSnapshotLoader<User>

  private readonly revokeSession: (() => Promise<void>) | undefined

  private readonly ttlMs: number

  private readonly signinService: DefaultSigninService | null

  private expiresAt = 0

  private inFlight: Promise<void> | null = null

  /** 重置代数：登出或切换用户后用于丢弃迟到的响应 */
  private generation = 0

  /** 允许项索引；替换整个 Map 表示一次权限快照更新 */
  private effects = new Map<string, AuthEffect>()

  /** 当前权限快照；用于聚合 `Any` 操作等判定 */
  private permissions: readonly AuthPermission[] = []

  private state: AuthState<User> = initialAuthState()

  constructor(options: DefaultAuthServiceOptions<User>) {
    super()
    this.loader = options.loader
    this.revokeSession = options.revokeSession
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
    this.signinService = options.signin === undefined
      ? null
      : new DefaultSigninService({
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

  public get hasManagePermission(): boolean {
    // 默认判定：只要拥有任意一个操作他人数据的 `Any` 权限即可管理；业务可覆盖补充非 `Any` 入口。
    return this.permissions.some(item => (
      item.effect === 'Allow'
      && ANY_DATA_OPERATION_SEGMENT.test(item.operationId)
    ))
  }

  public get signin(): SigninService | null {
    return this.signinService
  }

  /**
   * 同步判断权限表达式。
   *
   * 只有 `Allow` 视为可用：`AllowWithApiKey` 表示需要 API Key 调用，不参与界面交互权限。
   */
  public allows(access: Access): boolean {
    if (access === 'public') return true
    if (!this.ready) return false
    if (access === 'authenticated') return this.authenticated
    if (typeof access === 'string') return this.effects.get(access) === 'Allow'
    if (Array.isArray(access)) return access.every(item => this.allows(item))
    if ('anyOf' in access) return access.anyOf.some(item => this.allows(item))
    return false
  }

  /** 任意一个 `service:operationId` 命中 `Allow` 即为真；空集合返回 false。 */
  public allowsAny(operations: readonly OperationKey[]): boolean {
    return operations.some((operation) => this.effects.get(operation) === 'Allow')
  }

  /**
   * 把“是否需要登录、是否具备权限”的判断统一收在 auth service 内。
   * 路由守卫只负责把结果映射成重定向，菜单和组件也只消费 service 的判定。
   */
  public async authorize(access: Access): Promise<AuthDecision> {
    if (access === 'public') return 'allowed'

    await this.load()

    if (!this.authenticated) return 'unauthenticated'
    return this.allows(access) ? 'allowed' : 'denied'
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
    this.permissions = []
    this.expiresAt = 0
    this.signinService?.reset()
    this.commit(initialAuthState())
  }

  public async signOut(): Promise<void> {
    try {
      await this.revokeSession?.()
    } finally {
      this.reset()
    }
  }

  public override dispose(): void {
    this.signinService?.dispose()
    super.dispose()
  }

  private commit(state: AuthState<User>): void {
    this.state = state
    this.emit()
    // 页面刷新会先恢复持久化的等待态；只要会话已有效，就统一收起弹窗，
    // 避免登录成功后再次闪出「等待登录」。
    if (state.authenticated) this.dismissSignin()
  }

  private async fetch(generation: number): Promise<void> {
    this.commit({ ...this.state, loading: true })

    const result = await catchIt(() => this.loader())

    // reset() 之后迟到的响应整体作废，避免旧用户覆盖新会话。
    if (generation !== this.generation) return

    // 加载失败不覆盖已有结果：宁可沿用旧快照，也不要让界面整片消失。
    if (!result.isError()) {
      const { user, permissions } = result.value
      this.permissions = permissions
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
      })
      return
    }

    this.commit({ ...this.state, loading: false })
  }

  private dismissSignin(): void {
    if (this.signinService?.isDialogOpen === true) {
      void this.signinService.closeDialog()
    }
  }
}
