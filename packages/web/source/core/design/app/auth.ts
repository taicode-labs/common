import { defineGuard } from '../router/guard.js'
import { defineModule, getModuleDefinition } from '../unit/define.js'
import { AccessDeniedError } from '../router/runtime/access-error.js'

import type { AuthService } from '../../builtin/auth/index.js'
import type {
  Guard,
  GuardDefinition,
  GuardResult,
} from '../router/guard.js'
import type { RouteGuardMatch } from '../router/route.js'
import type {
  ClientModule,
  ServiceModule,
  StoreModule,
} from '../unit/define.js'
import type { ServiceContextFor } from '../unit/define.js'

export interface AuthDeniedContext {
  readonly match: RouteGuardMatch
  readonly reason: 'unauthenticated' | 'denied'
}

export type AuthDeniedHandler = (context: AuthDeniedContext) => GuardResult

/** auth 配置接入路由和内置访问页时使用的行为。 */
export interface AuthServiceBinding {
  /** 需要登录但当前为匿名时的去向；省略时渲染内置「需要登录」页 */
  readonly onUnauthenticated?: AuthDeniedHandler
  /** 已登录但没有声明权限时的去向；省略时渲染内置「无权限」页 */
  readonly onDenied?: AuthDeniedHandler
  /** 命中内置「需要登录」页时自动拉起登录流程；默认开启 */
  readonly autoSignin?: boolean
  /** 默认复用缓存；需要后续每次权限判定都刷新时改为 `refresh` */
  readonly strategy?: 'cache' | 'refresh'
  /** 是否在应用启动时预加载全局快照，默认开启 */
  readonly preload?: boolean
}

/** auth 创建阶段可以引用的模块层级；它不依赖其它 service 的声明顺序限制，由内核排图。 */
type AuthUseModule = StoreModule | ClientModule | ServiceModule
type AuthUses = readonly AuthUseModule[]

/**
 * 应用级 auth 配置。
 *
 * 它是应用固定槽位里的普通配置，不是 `defineService` 的产物：`create` 直接返回
 * `AuthService`，内核只在内部把它编译成固定名为 `auth` 的隐藏 service，用于依赖排序、
 * 初始化和释放。
 */
export interface AuthConfig<
  Uses extends AuthUses = [],
  Env = object,
> extends AuthServiceBinding {
  /** auth 创建时读取的 store / client / service；依赖仍须登记在对应 modules 槽位 */
  readonly uses?: Uses
  create(ctx: ServiceContextFor<Uses, Env>): AuthService | Promise<AuthService>
  init?(service: AuthService): void | Promise<void>
  dispose?(service: AuthService): void | Promise<void>
}

export type AnyAuthConfig = AuthConfig<AuthUses>

type AuthModule = ServiceModule<'auth', AuthService>

const authModules = new WeakMap<object, AuthModule>()

/** 把公开的 auth 配置编译成内部模块；同一份配置在多次装配中保持模块身份一致。 */
export function authModuleOf(config: AnyAuthConfig | undefined): AuthModule | undefined {
  if (config === undefined) return undefined
  const existing = authModules.get(config)
  if (existing !== undefined) return existing

  const module = defineModule<'service', 'auth', AuthService, AuthUses, object>('service', {
    name: 'auth',
    uses: config.uses ?? [],
    create: config.create as (ctx: unknown) => AuthService | Promise<AuthService>,
    ...(config.init === undefined
      ? {}
      : { init: config.init as (value: unknown) => void | Promise<void> }),
    ...(config.dispose === undefined
      ? {}
      : { dispose: config.dispose as (value: unknown) => void | Promise<void> }),
  })
  authModules.set(config, module)
  return module
}

/** 校验应用级 auth 配置；它是 modules 的固定槽位，不进入 services。 */
export function assertAuthConfig(auth: AnyAuthConfig | undefined): void {
  if (auth === undefined) return
  if (auth === null || typeof auth !== 'object') {
    throw new Error('[web] defineApp 的 modules.auth 必须是对象')
  }
  if ('service' in auth) {
    throw new Error('[web] defineApp 的 modules.auth 不再接受 service：请直接用 uses + create 声明实现')
  }
  if ('layer' in auth || 'name' in auth || 'kind' in auth) {
    throw new Error('[web] defineApp 的 modules.auth 不接受模块产物：请直接用 uses + create 声明实现')
  }
  if (typeof auth.create !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth 缺少 create 函数')
  }
  if (auth.uses !== undefined && !Array.isArray(auth.uses)) {
    throw new Error('[web] defineApp 的 modules.auth.uses 必须是数组（没有依赖就省略）')
  }
  for (const module of auth.uses ?? []) {
    const definition = getModuleDefinition(module)
    if (definition.layer !== 'store' && definition.layer !== 'client' && definition.layer !== 'service') {
      throw new Error(`[web] defineApp 的 modules.auth.uses 不能引用 ${definition.layer} 模块 "${String(module?.name)}"`)
    }
  }
  if (auth.init !== undefined && typeof auth.init !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.init 必须是函数')
  }
  if (auth.dispose !== undefined && typeof auth.dispose !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.dispose 必须是函数')
  }
  if (auth.onDenied !== undefined && typeof auth.onDenied !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.onDenied 必须是函数')
  }
  if (auth.onUnauthenticated !== undefined && typeof auth.onUnauthenticated !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.onUnauthenticated 必须是函数')
  }
  if (auth.autoSignin !== undefined && typeof auth.autoSignin !== 'boolean') {
    throw new Error('[web] defineApp 的 modules.auth.autoSignin 必须是布尔值')
  }
  if (auth.strategy !== undefined && auth.strategy !== 'cache' && auth.strategy !== 'refresh') {
    throw new Error(`[web] defineApp 的 modules.auth.strategy 只能是 'cache' / 'refresh'，收到 "${String(auth.strategy)}"`)
  }
  if (auth.preload !== undefined && typeof auth.preload !== 'boolean') {
    throw new Error('[web] defineApp 的 modules.auth.preload 必须是布尔值')
  }
}

/**
 * 创建显式的 auth 路由守卫。
 *
 * 登录态与权限判定都由 auth service 的 `authorize()` 完成，守卫只负责把
 * `unauthenticated` / `denied` 映射成业务指定的导航结果。显式守卫不假设应用启动时
 * 已经预加载，因此 `refresh` 策略从首次判定起就强制刷新；自动追加的守卫则复用预加载快照。
 */
export function createAuthGuard(
  config: AnyAuthConfig,
): GuardDefinition<[AuthModule]> {
  return createAuthGuardWithPolicy(config, true)
}

function createAuthGuardWithPolicy(
  config: AnyAuthConfig,
  refreshFirst: boolean,
): GuardDefinition<[AuthModule]> {
  const strategy = config.strategy ?? 'cache'
  const authModule = authModuleOf(config)!
  let checked = false

  return defineGuard({
    uses: [authModule] as const,
    run: async (context) => {
      const access = context.match.access
      if (access === undefined || access === 'public') return

      const auth = context.services.auth
      if (auth === undefined) {
        throw new Error('[web] 权限守卫缺少内部 auth service：确认 modules.auth 已通过 defineApp 装配')
      }

      // 启动预加载已经拿到新快照；首次判定直接复用它，后续导航才按 refresh 强制更新。
      if (strategy === 'refresh' && (refreshFirst || checked)) {
        await auth.refresh()
      }
      const decision = await auth.authorize(access)
      checked = true

      if (context.signal.aborted) return
      if (decision === 'unauthenticated') {
        if (config.onUnauthenticated !== undefined) {
          return config.onUnauthenticated({ match: context.match, reason: 'unauthenticated' })
        }
        throw new AccessDeniedError('unauthenticated', access)
      }
      if (decision === 'denied') {
        if (config.onDenied !== undefined) {
          return config.onDenied({ match: context.match, reason: 'denied' })
        }
        throw new AccessDeniedError('denied', access)
      }
    },
  })
}

/** 内核自动追加的权限守卫；业务守卫先执行，鉴权完成后才读取权限快照 */
export function createConfiguredAuthGuard(config: AnyAuthConfig): Guard {
  // 应用启动已经预加载过一次，首次路由判定直接复用，后续导航才刷新。
  return createAuthGuardWithPolicy(config, false)
}
