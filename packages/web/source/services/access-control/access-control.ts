import { catchIt } from '@taicode/common-base'

import { ServiceStore } from '../../core/service-store.js'
import type {
  WebAuthKey,
  WebAuthMode,
  WebAuthRequirement,
  WebAuthService,
  WebAuthState,
} from '../../core/access-control.js'

/**
 * auth service 的权限快照实现。
 *
 * 设计前提：界面权限不另立一套 key，而是**由 API 权限派生**。
 * account 的权限原子单位就是路由的 operationId（service + operationId），
 * 各业务服务启动时会把自己的操作目录自注册到 account；
 * 因此「页面/按钮是否可见」与「接口是否放行」指向同一个 key，不存在第二份事实。
 *
 * 数据来源是 account 的 `listSelfUserPermissionApi` 批量接口：
 * 一次拉取当前用户的全部允许项，之后所有判定都在本地查表完成。
 * 接口只返回“被允许的操作”，不返回任何身份概念，因此前端也不需要区分
 * 管理员与普通用户 —— 它只是权限模型的一个视图。
 *
 * 安全边界不在这里 —— 前端判定只决定「显示什么」，
 * 真正的拦截始终由服务端网关（plugins/auth.ts -> gateway/verify）负责。
 *
 * 本模块只提供 auth service 中的状态机与接口能力判定，不注册任何全局状态；
 * 实例由调用方（业务应用）创建并持有，因此同一实例可以同时被路由守卫、
 * 侧边栏与按钮读取。
 *
 * 继承 `ServiceStore`：组件用 `useServiceState(control)` 订阅，加载完成后重新渲染；
 * 判定方法本身是同步查表。
 */

/** 权限 key：判定一项操作所需的最小信息（service + operationId） */
export type AuthKey = WebAuthKey

/** @deprecated 使用 `AuthKey` */
export type AccessKey = AuthKey

/**
 * 组件与守卫可接受的权限声明。
 *
 * 字符串必须已经是 `service:operationId` 形式的稳定键；结构化 key 便于业务按字段组装。
 */
export type AuthRequirement = WebAuthRequirement

/** @deprecated 使用 `AuthRequirement` */
export type AccessRequirement = AuthRequirement

export type AuthMode = WebAuthMode

/** @deprecated 使用 `AuthMode` */
export type AccessMode = AuthMode

/** 权限判定结果，与服务端 PermissionEffect 一致 */
export type AuthEffect = 'Allow' | 'Deny' | 'AllowWithApiKey'

/** @deprecated 使用 `AuthEffect` */
export type AccessEffect = AuthEffect

export type AuthDecision = {
  service: string
  operationId: string
  effect: AuthEffect
}

/** @deprecated 使用 `AuthDecision` */
export type AccessDecision = AuthDecision

/** 由业务应用提供，负责用各自的 API 客户端调用 account 拉取允许的操作清单 */
export type AuthSnapshotLoader = () => Promise<AuthDecision[]>

/** @deprecated 使用 `AuthSnapshotLoader` */
export type AccessSnapshotLoader = AuthSnapshotLoader

export type AuthOptions = {
  loader: AuthSnapshotLoader
  /** 快照有效期，默认 5 分钟 */
  ttlMs?: number
}

/** @deprecated 使用 `AuthOptions` */
export type AccessControlOptions = AuthOptions

/** 供 `useServiceState` 订阅的只读状态；`version` 在允许项变化时自增 */
export type AuthState = WebAuthState

/** @deprecated 使用 `AuthState` */
export type AccessState = AuthState

const INITIAL_STATE: AuthState = { inited: false, loading: false, size: 0, version: 0 }

const DEFAULT_TTL_MS = 5 * 60_000

/** 拼接判定键，与 account 的匹配规则一致 */
export function createAuthKey(service: string, operationId: string): string {
  return `${service}:${operationId}`
}

/** @deprecated 使用 `createAuthKey` */
export const createAccessKey = createAuthKey

export function authRequirementKey(requirement: string | AuthKey): string {
  return typeof requirement === 'string'
    ? requirement
    : createAuthKey(requirement.service, requirement.operationId)
}

/** @deprecated 使用 `authRequirementKey` */
export const accessRequirementKey = authRequirementKey

export function normalizeAuthRequirements(requirement: AuthRequirement): readonly string[] {
  const requirements = typeof requirement === 'string' || !Array.isArray(requirement)
    ? [requirement as string | AuthKey]
    : requirement
  return requirements.map(authRequirementKey)
}

/** @deprecated 使用 `normalizeAuthRequirements` */
export const normalizeAccessRequirements = normalizeAuthRequirements

export class AuthService extends ServiceStore<AuthState> implements WebAuthService {

  private readonly loader: AuthSnapshotLoader

  private readonly ttlMs: number

  private expiresAt = 0

  private inFlight: Promise<void> | null = null

  /** 重置代数：登出/切换用户后用于丢弃迟到的响应 */
  private generation = 0

  /** 允许项索引；替换整个 Map 表示一次快照更新 */
  private effects = new Map<string, AuthEffect>()

  private state: AuthState = INITIAL_STATE

  constructor(options: AuthOptions) {
    super()
    this.loader = options.loader
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  }

  /** 状态全部收在 `state` 上；订阅与快照缓存由基类负责 */
  protected build(): AuthState {
    return this.state
  }

  /** 是否已完成过一次成功加载 */
  public get inited(): boolean {
    return this.state.inited
  }

  /** 是否正在加载 */
  public get loading(): boolean {
    return this.state.loading
  }

  /** 已加载的允许项数量 */
  public get size(): number {
    return this.state.size
  }

  /**
   * 查询单个操作的效果。
   * @returns 'Allow' | 'AllowWithApiKey' | 'Deny'；尚未加载完成时返回 null
   */
  public effect(service: string, operationId: string): AuthEffect | null {
    if (!this.inited) return null
    return this.effects.get(createAuthKey(service, operationId)) ?? 'Deny'
  }

  /**
   * 是否允许该操作。
   * AllowWithApiKey 同样视为「允许」——它表示需要携带 API Key 调用，
   * 而不是不可用；需要区分时用 needsApiKey。
   */
  public can(service: string, operationId: string): boolean {
    const effect = this.effect(service, operationId)
    return effect === 'Allow' || effect === 'AllowWithApiKey'
  }

  /** 按完整键（`service:operationId`）判断是否允许 */
  public canKey(key: string): boolean {
    if (!this.inited) return false
    const effect = this.effects.get(key)
    return effect === 'Allow' || effect === 'AllowWithApiKey'
  }

  /**
   * 判断一项或多项权限。
   *
   * - 默认 `all`，要求每个权限都允许；
   * - `any` 时命中任意一项即可；
   * - 快照未完成加载时一律返回 false。
   */
  public allows(requirement: AuthRequirement, mode: AuthMode = 'all'): boolean {
    if (!this.inited) return false

    const keys = normalizeAuthRequirements(requirement)
    if (keys.length === 0) return mode === 'all'
    return mode === 'any'
      ? keys.some(key => this.canKey(key))
      : keys.every(key => this.canKey(key))
  }

  /** 是否需要携带 API Key 才能调用（应在界面上提示而非隐藏入口） */
  public needsApiKey(service: string, operationId: string): boolean {
    return this.effect(service, operationId) === 'AllowWithApiKey'
  }

  /** 是否已被明确拒绝 */
  public isDenied(service: string, operationId: string): boolean {
    return this.effect(service, operationId) === 'Deny'
  }

  /**
   * 该服务下是否存在任意一个被允许的操作。
   * 用于「管理控制台」这类聚合入口的显隐：只要服务内有任何可用操作就值得进入，
   * 避免出现「能进后台但什么都干不了」的空入口。
   */
  public canAnyInService(service: string): boolean {
    if (!this.inited) return false

    const prefix = `${service}:`
    for (const [key, effect] of this.effects) {
      if (key.startsWith(prefix) && (effect === 'Allow' || effect === 'AllowWithApiKey')) {
        return true
      }
    }
    return false
  }

  /** 给定的一组操作中是否至少允许一个 */
  public canAny(keys: readonly AuthKey[]): boolean {
    return this.allows(keys, 'any')
  }

  /** 给定的一组操作是否全部允许 */
  public canAll(keys: readonly AuthKey[]): boolean {
    return this.allows(keys, 'all')
  }

  /**
   * 加载快照。
   * 命中有效期内的缓存或已有在途请求时直接复用，因此可以在守卫里放心调用。
   */
  public async load(force: boolean = false): Promise<void> {
    if (!force && this.inited && this.expiresAt > Date.now()) return
    if (this.inFlight !== null) {
      await this.inFlight
      return
    }

    const task = this.fetch(this.generation)
    this.inFlight = task

    await task

    // 只清理自己这一次的请求：reset() 之后发起的请求不能被旧请求的收尾逻辑顶掉
    if (this.inFlight === task) {
      this.inFlight = null
    }
  }

  /** 强制刷新，忽略缓存 */
  public async refresh(): Promise<void> {
    await this.load(true)
  }

  /** 清空状态（登出、切换用户时调用），并丢弃在途响应 */
  public reset(): void {
    this.generation++
    this.inFlight = null
    this.effects = new Map()
    this.expiresAt = 0
    this.commit({ ...INITIAL_STATE, version: this.state.version + 1 })
  }

  private commit(patch: Partial<AuthState>): void {
    this.state = { ...this.state, ...patch }
    this.emit()
  }

  private async fetch(generation: number): Promise<void> {
    this.commit({ loading: true })

    const result = await catchIt(() => this.loader())

    // reset() 之后迟到的响应整体作废：既不改数据，也不清 loading —— 新请求可能正在飞
    if (generation !== this.generation) return

    // 加载失败不覆盖已有结果：宁可沿用旧快照，也不要让界面整片消失
    if (!result.isError()) {
      this.effects = new Map(result.value.map((item): [string, AuthEffect] => [
        createAuthKey(item.service, item.operationId),
        item.effect,
      ]))
      this.expiresAt = Date.now() + this.ttlMs
      this.commit({
        inited: true,
        loading: false,
        size: this.effects.size,
        version: this.state.version + 1,
      })
      return
    }

    this.commit({ loading: false })
  }
}

/** @deprecated 使用 `AuthService` */
export { AuthService as AccessControl }
