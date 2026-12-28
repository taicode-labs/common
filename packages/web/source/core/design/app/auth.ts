import { defineGuard } from '../router/guard.js'
import { WebAccessDeniedError } from '../router/runtime/access-error.js'

import type { WebAuthService } from '../../builtin/auth/index.js'
import type {
  WebGuard,
  WebGuardDefinition,
  WebGuardResult,
} from '../router/guard.js'
import type { WebRoutePageMatch } from '../router/route.js'
import type { WebServiceModule } from '../unit/define.js'

export interface WebAuthDeniedContext {
  readonly match: WebRoutePageMatch
  readonly reason: 'unauthenticated' | 'denied'
}

export type WebAuthDeniedHandler = (context: WebAuthDeniedContext) => WebGuardResult

/**
 * 应用级 auth service 配置。
 *
 * 内核会把这个 service 并入路由依赖、启动时预加载、通过 `useAuth()` 暴露，
 * 并在业务守卫之后自动执行路由 `access` 检查。业务不需要再包 Provider 或手工挂
 * 权限守卫。
 */
export interface WebAppAuthOptions<Service extends WebServiceModule<string, WebAuthService> = WebServiceModule<string, WebAuthService>> {
  readonly service: Service
  /**
   * 需要登录但当前为匿名时的去向。省略时由内核在命中位置渲染内置「需要登录」页，
   * 不执行被拦截页面的 loader，也不替换外壳。
   */
  readonly onUnauthenticated?: WebAuthDeniedHandler
  /**
   * 已登录但没有声明权限时的去向。省略时由内核渲染内置「无权限」页（同样保留外壳）。
   */
  readonly onDenied?: WebAuthDeniedHandler
  /**
   * 命中受保护页面但当前未登录、且配置了 `auth.signin` 时，是否自动拉起登录流程
   * （打开内置登录弹窗）。默认开启；只有走内置「需要登录」页时生效，配置了
   * `onUnauthenticated` 的业务跳转不受影响。
   */
  readonly autoSignin?: boolean
  /** 默认复用缓存；需要后续每次权限判定都刷新时改为 `refresh` */
  readonly strategy?: 'cache' | 'refresh'
  /** 是否在应用启动时预加载全局快照，默认开启 */
  readonly preload?: boolean
}

export type AuthGuardOptions<Service extends WebServiceModule<string, WebAuthService>> =
  WebAppAuthOptions<Service>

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
  if (options.onDenied !== undefined && typeof options.onDenied !== 'function') {
    throw new Error('[web] auth.onDenied 必须是函数')
  }
  if (options.onUnauthenticated !== undefined && typeof options.onUnauthenticated !== 'function') {
    throw new Error('[web] auth.onUnauthenticated 必须是函数')
  }
  if (options.autoSignin !== undefined && typeof options.autoSignin !== 'boolean') {
    throw new Error('[web] auth.autoSignin 必须是布尔值')
  }
  if (options.strategy !== undefined && options.strategy !== 'cache' && options.strategy !== 'refresh') {
    throw new Error(`[web] auth.strategy 只能是 'cache' / 'refresh'，收到 "${String(options.strategy)}"`)
  }
  if (options.preload !== undefined && typeof options.preload !== 'boolean') {
    throw new Error('[web] auth.preload 必须是布尔值')
  }
}

/**
 * 创建显式的 auth 路由守卫。
 *
 * 登录态与权限判定都由 auth service 的 `authorize()` 完成，守卫只负责把
 * `unauthenticated` / `denied` 映射成业务指定的导航结果。显式守卫不假设应用启动时
 * 已经预加载，因此 `refresh` 策略从首次判定起就强制刷新；自动追加的守卫则复用预加载快照。
 */
export function createAuthGuard<Service extends WebServiceModule<string, WebAuthService>>(
  options: AuthGuardOptions<Service>,
): WebGuardDefinition<[Service]> {
  return createAuthGuardWithPolicy(options, true)
}

function createAuthGuardWithPolicy<Service extends WebServiceModule<string, WebAuthService>>(
  options: AuthGuardOptions<Service>,
  refreshFirst: boolean,
): WebGuardDefinition<[Service]> {
  const strategy = options.strategy ?? 'cache'
  let checked = false

  return defineGuard({
    uses: [options.service] as const,
    run: async (context) => {
      const access = context.match.access
      if (access === undefined || access === 'public') return

      const auth = (context.services as Readonly<Record<string, WebAuthService>>)[options.service.name]
      if (auth === undefined) {
        throw new Error('[web] 权限守卫缺少 auth service：检查 defineWeb({ auth })')
      }

      // 启动预加载已经拿到新快照；首次判定直接复用它，后续导航才按 refresh 强制更新。
      if (strategy === 'refresh' && (refreshFirst || checked)) {
        await auth.refresh()
      }
      const decision = await auth.authorize(access)
      checked = true

      if (context.signal.aborted) return
      if (decision === 'unauthenticated') {
        if (options.onUnauthenticated !== undefined) {
          return options.onUnauthenticated({ match: context.match, reason: 'unauthenticated' })
        }
        throw new WebAccessDeniedError('unauthenticated', access)
      }
      if (decision === 'denied') {
        if (options.onDenied !== undefined) {
          return options.onDenied({ match: context.match, reason: 'denied' })
        }
        throw new WebAccessDeniedError('denied', access)
      }
    },
  })
}

/** 内核自动追加的权限守卫；业务守卫先执行，鉴权完成后才读取权限快照 */
export function createConfiguredAuthGuard(options: WebAppAuthOptions): WebGuard {
  // 应用启动已经预加载过一次，首次路由判定直接复用，后续导航才刷新。
  return createAuthGuardWithPolicy(options, false)
}
