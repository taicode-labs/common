import { action, computed, observable, runInAction } from 'mobx'
import { catchIt } from '@taicode/common-base'

/**
 * 访问控制（界面权限）原语。
 *
 * 设计前提：界面权限不另立一套 key，而是**由 API 权限派生**。
 * account 的权限原子单位就是路由的 operationId（service + operation），
 * 各业务服务启动时会把自己的操作目录自注册到 account；
 * 因此「页面/按钮是否可见」与「接口是否放行」指向同一个 key，不存在第二份事实。
 *
 * 数据来源是 account 的 `listAllowedPermissionOperation` 批量接口：
 * 一次拉取当前用户的全部允许项，之后所有判定都在本地查表完成。
 *
 * 安全边界不在这里 —— 前端判定只决定「显示什么」，
 * 真正的拦截始终由服务端网关（plugins/auth.ts -> gateway/verify）负责。
 *
 * 本模块只提供状态机与判定逻辑，不注册任何全局状态；
 * 实例由调用方（业务应用）创建并持有，因此同一实例可以同时被
 * 路由守卫、侧边栏与按钮读取。
 */

/** 权限判定结果，与服务端 PermissionEffect 一致 */
export type AccessEffect = 'Allow' | 'Deny' | 'AllowWithApiKey'

export type AccessDecision = {
  service: string
  operation: string
  effect: AccessEffect
}

/** 一次拉取到的完整快照 */
export type AccessSnapshot = {
  /** 当前用户是否为管理员；为 true 时全部操作视为允许（与服务端管理员放行语义一致） */
  admin: boolean
  /** 允许的操作；未出现在列表中的 service+operation 一律视为拒绝 */
  list: AccessDecision[]
}

/** 由业务应用提供，负责用各自的 API 客户端调用 account */
export type AccessSnapshotLoader = () => Promise<AccessSnapshot>

export type AccessControlOptions = {
  loader: AccessSnapshotLoader
  /** 快照有效期，默认 5 分钟 */
  ttlMs?: number
}

const DEFAULT_TTL_MS = 5 * 60_000

/** 拼接判定键，与 account 的匹配规则一致 */
export function createAccessKey(service: string, operation: string): string {
  return `${service}:${operation}`
}

export class AccessControl {

  private readonly loader: AccessSnapshotLoader

  private readonly ttlMs: number

  private expiresAt = 0

  private inFlight: Promise<void> | null = null

  /** 重置代数：登出/切换用户后用于丢弃迟到的响应 */
  private generation = 0

  /** 是否已完成过一次成功加载 */
  @observable
  public accessor inited: boolean = false

  /** 当前用户是否为管理员 */
  @observable
  public accessor admin: boolean = false

  /** 是否正在加载 */
  @observable
  public accessor loading: boolean = false

  /**
   * 允许项索引。
   * 这里刻意用 observable.map：组件在 render 中调用 can()/canAnyInService()
   * 时会自动建立依赖，加载完成后无需额外的订阅机制即可重新渲染。
   */
  private readonly effects = observable.map<string, AccessEffect>()

  constructor(options: AccessControlOptions) {
    this.loader = options.loader
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  }

  /** 已加载的允许项数量 */
  @computed
  get size(): number {
    return this.effects.size
  }

  /** 是否已经可以给出确定结论 */
  @computed
  get ready(): boolean {
    return this.inited || this.admin
  }

  /**
   * 查询单个操作的效果。
   * @returns 'Allow' | 'AllowWithApiKey' | 'Deny'；尚未加载完成时返回 null
   */
  public effect(service: string, operation: string): AccessEffect | null {
    if (this.admin) return 'Allow'
    if (!this.inited) return null
    return this.effects.get(createAccessKey(service, operation)) ?? 'Deny'
  }

  /**
   * 是否允许该操作。
   * AllowWithApiKey 同样视为「允许」——它表示需要携带 API Key 调用，
   * 而不是不可用；需要区分时用 needsApiKey。
   */
  public can(service: string, operation: string): boolean {
    const effect = this.effect(service, operation)
    return effect === 'Allow' || effect === 'AllowWithApiKey'
  }

  /** 是否需要携带 API Key 才能调用（应在界面上提示而非隐藏入口） */
  public needsApiKey(service: string, operation: string): boolean {
    return this.effect(service, operation) === 'AllowWithApiKey'
  }

  /** 是否已被明确拒绝 */
  public isDenied(service: string, operation: string): boolean {
    return this.effect(service, operation) === 'Deny'
  }

  /**
   * 该服务下是否存在任意一个被允许的操作。
   * 用于「管理控制台」这类聚合入口的显隐：只要服务内有任何可用操作就值得进入，
   * 避免出现「能进后台但什么都干不了」的空入口。
   */
  public canAnyInService(service: string): boolean {
    if (this.admin) return true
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
  public canAny(keys: Array<{ service: string; operation: string }>): boolean {
    return keys.some(key => this.can(key.service, key.operation))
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
  @action
  public reset(): void {
    this.generation++
    this.inFlight = null
    this.admin = false
    this.effects.clear()
    this.inited = false
    this.loading = false
    this.expiresAt = 0
  }

  private async fetch(generation: number): Promise<void> {
    runInAction(() => {
      this.loading = true
    })

    const result = await catchIt(() => this.loader())

    // 加载失败不覆盖已有结果：宁可沿用旧快照，也不要让界面整片消失
    if (!result.isError() && generation === this.generation) {
      const snapshot = result.value
      runInAction(() => {
        this.admin = snapshot.admin
        this.effects.replace(snapshot.list.map((item): [string, AccessEffect] => [
          createAccessKey(item.service, item.operation),
          item.effect,
        ]))
        this.inited = true
        this.expiresAt = Date.now() + this.ttlMs
      })
    }

    runInAction(() => {
      this.loading = false
    })
  }
}
