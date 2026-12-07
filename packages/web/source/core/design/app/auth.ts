import type { WebAuthService } from '../../builtin/auth/index.js'
import type { WebGuard, WebGuardContext, WebGuardResult } from '../router/guard.js'
import type { WebServiceModule } from '../unit/define.js'

export type WebAuthDeniedHandler = (
  context: WebGuardContext,
) => WebGuardResult | Promise<WebGuardResult>

/**
 * 应用级 auth service 配置。
 *
 * 内核会把这个 service 并入路由依赖、启动时预加载、注入 `useCore().auth`，
 * 并在业务守卫之后自动执行路由 meta 上的权限检查。业务不需要再包 Provider 或手工挂
 * 权限守卫。
 */
export interface WebAppAuthOptions<Service extends WebServiceModule<string, WebAuthService> = WebServiceModule<string, WebAuthService>> {
  readonly service: Service
  /** 需要登录但当前为匿名时，由业务决定去登录页还是其它页面 */
  readonly onUnauthenticated: WebAuthDeniedHandler
  /** 已登录但没有声明的接口权限时，由业务决定去向 */
  readonly onDenied: WebAuthDeniedHandler
  /** 默认复用缓存；需要后续每次权限判定都刷新时改为 `refresh` */
  readonly strategy?: 'cache' | 'refresh'
  /** 是否在应用启动时预加载全局快照，默认开启 */
  readonly preload?: boolean
}

export function assertAuth(options: WebAppAuthOptions | undefined, services: readonly WebServiceModule[] | undefined): void {
  if (options === undefined) return
  if (options === null || typeof options !== 'object') {
    throw new Error('[web] defineWeb 的 auth 必须是对象')
  }
  if (options.service?.layer !== 'service') {
    throw new Error('[web] auth.service 必须是 service 模块')
  }
  if (!(services ?? []).includes(options.service)) {
    throw new Error(`[web] auth.service "${options.service.name}" 必须登记在 services 槽位`)
  }
  if (typeof options.onDenied !== 'function') {
    throw new Error('[web] auth.onDenied 必须是函数')
  }
  if (typeof options.onUnauthenticated !== 'function') {
    throw new Error('[web] auth.onUnauthenticated 必须是函数')
  }
  if (options.strategy !== undefined && options.strategy !== 'cache' && options.strategy !== 'refresh') {
    throw new Error(`[web] auth.strategy 只能是 'cache' / 'refresh'，收到 "${String(options.strategy)}"`)
  }
  if (options.preload !== undefined && typeof options.preload !== 'boolean') {
    throw new Error('[web] auth.preload 必须是布尔值')
  }
}

/** 内核自动追加的权限守卫；业务守卫先执行，鉴权完成后才读取权限快照 */
export function createConfiguredAuthGuard(options: WebAppAuthOptions): WebGuard {
  const strategy = options.strategy ?? 'cache'
  let checked = false

  return async (context) => {
    const declared = context.meta.permissions ?? context.meta.permission
    const requirement = Array.isArray(declared) && declared.length === 0 ? undefined : declared
    const requiresAuth = context.meta.requiresAuth === true
    if (!requiresAuth && requirement === undefined) return

    const auth = context.auth
    if (auth === undefined) {
      throw new Error('[web] 权限守卫缺少 auth service：检查 defineWeb({ auth })')
    }

    // 启动预加载已经拿到新快照；首次判定直接复用它，后续导航才按 refresh 强制更新。
    if (strategy === 'refresh' && checked) {
      await auth.refresh()
    } else {
      await auth.load()
    }
    checked = true

    if (context.signal.aborted) return
    if (requiresAuth && !auth.authenticated) {
      return options.onUnauthenticated(context)
    }
    if (requirement !== undefined && !auth.allows(requirement, context.meta.permissionMode)) {
      return options.onDenied(context)
    }
  }
}
