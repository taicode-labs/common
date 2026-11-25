import type { WebModule, WebViewOf } from './define.js'
import type { WebRouteMatch } from './route.js'

/**
 * 守卫（设计文档 5.4）：在 `defineWebApp` 注册一次，每次导航按顺序执行。
 *
 * 路由节点只声明 `meta`，守卫读取合并后的 meta 决定行为；这样鉴权策略集中在一处，
 * 新增路由不会漏挂守卫。
 */
export interface WebRouteMeta {
  readonly requiresAuth?: boolean
  readonly permission?: string
}

export type WebGuardResult =
  | void
  | string
  | {
      readonly to: string
      readonly search?: unknown
      readonly hash?: string
      readonly replace?: boolean
    }

export interface WebRequestContext {
  readonly url: URL
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly cookies: Readonly<Record<string, string | undefined>>
  readonly signal: AbortSignal
}

export interface WebGuardContext<Uses extends readonly WebModule[] = []> {
  /** 规范化后的 pathname */
  readonly path: string
  /** 完整匹配：chain / leaf / params / search / hash / meta */
  readonly match: WebRouteMatch
  readonly meta: Readonly<WebRouteMeta>
  readonly params: Readonly<Record<string, string | undefined>>
  readonly search: unknown
  readonly hash: string
  readonly services: WebViewOf<Uses, 'service'>
  /** 仅 SSR 时存在；鉴权读 cookie，不读 localStorage */
  readonly request?: WebRequestContext
  readonly signal: AbortSignal
}

export type WebGuardFunction<Uses extends readonly WebModule[] = []> =
  (context: WebGuardContext<Uses>) => WebGuardResult | Promise<WebGuardResult>

export interface WebGuardDefinition<Uses extends readonly WebModule[] = []> {
  readonly uses: Uses
  /** SSR 时是否执行；默认 run。skip 只用于依赖浏览器的非访问控制逻辑 */
  readonly server?: 'run' | 'skip'
  readonly run: WebGuardFunction<Uses>
}

export type WebGuard = WebGuardFunction | WebGuardDefinition

export interface WebGuardInput<Uses extends readonly WebModule[] = []> {
  readonly uses?: Uses
  readonly server?: 'run' | 'skip'
  readonly run: WebGuardFunction<Uses>
}

/**
 * 声明一个守卫。`uses` 由装配器并入路由层的依赖闭包，同一 service 只构造一次。
 *
 * ```ts
 * const requireAuth = defineGuard({
 *   uses: [account],
 *   run: ({ meta, services, signal }) => {
 *     if (meta.requiresAuth !== true) return
 *     if (services.account.current === null) return { to: '/login' }
 *   },
 * })
 * ```
 */
export function defineGuard<Uses extends readonly WebModule[] = []>(definition: WebGuardInput<Uses>): WebGuardDefinition<Uses> {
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