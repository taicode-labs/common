import type { ServiceModule, ViewOf } from '../unit/define.js'
import type { AuthService } from '../../builtin/auth/index.js'
import type { RouteGuardMatch } from './route.js'

/**
 * 守卫（设计文档 5.4）：在 `defineApp` 注册一次，每次导航按顺序执行。
 *
 * 路由节点只声明 `meta`，守卫读取合并后的 meta 决定行为；这样鉴权策略集中在一处，
 * 新增路由不会漏挂守卫。
 */
/**
 * 路由节点上的声明式策略数据。
 *
 * 业务可以在自己的类型里扩展这个接口（`declare module '@taicode/common-web/core'`），
 * 守卫与页面读的是同一份合并结果。权限是路由的一等字段 `access`，不放在这里。
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouteMeta {}

export type GuardResult =
  | void
  | string
  | {
      readonly to: string
      readonly search?: unknown
      readonly hash?: string
      readonly replace?: boolean
    }

export interface RequestContext {
  readonly url: URL
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly cookies: Readonly<Record<string, string | undefined>>
  readonly signal: AbortSignal
}

export interface GuardContext<Uses extends readonly ServiceModule[] = []> {
  /** 即将进入的叶子页面：path / params / search / hash / meta / access 都从这里读取 */
  readonly match: RouteGuardMatch
  readonly services: ViewOf<Uses, 'service'>
  /**
   * 应用级 `modules.auth` 的同一实例。
   *
   * 业务守卫需要做初始化、游客态或入口分流时直接读取这份登录态，不要另建一个
   * `account` / `session` service 复制用户与权限快照。没有配置 auth 时省略。
   */
  readonly auth?: AuthService
  /** 仅 SSR 时存在；鉴权读 cookie，不读 localStorage */
  readonly request?: RequestContext
  readonly signal: AbortSignal
}

export type GuardFunction<Uses extends readonly ServiceModule[] = []> =
  (context: GuardContext<Uses>) => GuardResult | Promise<GuardResult>

export interface GuardDefinition<Uses extends readonly ServiceModule[] = []> {
  readonly uses: Uses
  /** SSR 时是否执行；默认 run。skip 只用于依赖浏览器的非鉴权逻辑 */
  readonly server?: 'run' | 'skip'
  readonly run: GuardFunction<Uses>
}

/** 任意 `uses` 的守卫：装配阶段按运行时形状处理，泛型在这里擦除 */
export type Guard =
  | GuardFunction<readonly ServiceModule[]>
  | GuardDefinition<readonly ServiceModule[]>

export interface GuardInput<Uses extends readonly ServiceModule[] = []> {
  readonly uses?: Uses
  readonly server?: 'run' | 'skip'
  readonly run: GuardFunction<Uses>
}

/**
 * 归一化后的守卫：只在内核里使用。
 *
 * 与 `GuardDefinition` 的区别只是泛型被擦除——`uses` 不再按具体模块推导，
 * 装配器据此计算依赖边，路由编译时按这份形状执行。
 */
export interface GuardTask {
  readonly uses: readonly ServiceModule[]
  readonly server?: 'run' | 'skip'
  /** 参数由具体 `uses` 推导；内核调用时已经构建好完整上下文 */
  readonly run: (context: never) => GuardResult | Promise<GuardResult>
}

/**
 * 归一化守卫：函数形态等价于没有 `uses` 的 `{ run }`。
 *
 * `defineApp` 与装配器都走这里，因此 `guards` 里直接写函数也可以，形状错误在
 * `defineApp` 阶段就会报出来，而不是等到首次导航。
 */
export function resolveGuard(guard: Guard): GuardTask {
  if (typeof guard === 'function') {
    return Object.freeze({ uses: [] as readonly ServiceModule[], run: guard })
  }
  if (guard === null || typeof guard !== 'object') {
    throw new Error(`[web] guards 里的守卫必须是函数或 defineGuard 的产物，收到 ${guard === null ? 'null' : typeof guard}`)
  }
  if (typeof guard.run !== 'function') {
    throw new Error('[web] guards 里的守卫缺少 run 函数')
  }
  const uses = (guard.uses ?? []) as readonly ServiceModule[]
  if (!Array.isArray(uses)) {
    throw new Error('[web] 守卫的 uses 必须是数组（没有依赖就省略）')
  }
  for (const module of uses) {
    if (module?.layer !== 'service') {
      throw new Error(`[web] 守卫的 uses 只接受 service 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }
  if (guard.server !== undefined && guard.server !== 'run' && guard.server !== 'skip') {
    throw new Error(`[web] 守卫的 server 只能是 'run' / 'skip'，收到 "${String(guard.server)}"`)
  }
  return Object.freeze({
    uses,
    ...(guard.server === undefined ? {} : { server: guard.server }),
    run: guard.run,
  })
}

/**
 * 声明一个守卫。`uses` 由装配器并入路由层的依赖闭包，同一 service 只构造一次。
 *
 * ```ts
 * const requireAuth = defineGuard({
 *   uses: [account],
 *   run: ({ match, services, signal }) => {
 *     if (match.access !== 'authenticated') return
 *     if (services.account.current === null) return { to: '/login' }
 *   },
 * })
 * ```
 */
export function defineGuard<Uses extends readonly ServiceModule[] = []>(definition: GuardInput<Uses>): GuardDefinition<Uses> {
  if (definition == null) {
    throw new Error('[web] defineGuard 需要定义对象')
  }
  if (typeof definition.run !== 'function') {
    throw new Error('[web] defineGuard 需要 run 函数')
  }
  if (definition.server !== undefined && definition.server !== 'run' && definition.server !== 'skip') {
    throw new Error(`[web] defineGuard 的 server 只能是 'run' / 'skip'，收到 "${String(definition.server)}"`)
  }

  const uses = (definition.uses ?? []) as Uses
  return Object.freeze({
    uses,
    ...(definition.server === undefined ? {} : { server: definition.server }),
    run: definition.run,
  })
}
