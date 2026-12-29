import { catchIt } from '@taicode/common-base'

import { DefaultAuthService } from '../../builtin/auth/service.js'
import { defineGuard } from '../router/guard.js'
import { AccessDeniedError } from '../router/runtime/access-error.js'
import { defineModule, getModuleDefinition } from '../unit/define.js'

import type {
  AuthService,
  AuthSnapshot,
  SigninCheckResult,
  SigninTicket,
} from '../../builtin/auth/index.js'
import type { SigninApiError } from '../../builtin/auth/signin.js'
import type { Guard, GuardDefinition } from '../router/guard.js'
import type {
  ClientModule,
  ServiceContextFor,
  ServiceModule,
  StoreModule,
} from '../unit/define.js'

/** auth 可以引用的应用模块层级；由内核按模块图完成依赖排序。 */
type AuthUseModule = StoreModule | ClientModule | ServiceModule
type AuthUses = readonly AuthUseModule[]

/**
 * Web auth 协议适配器。
 *
 * 业务只提供会话快照、远端撤销和票据登录协议；缓存、并发加载、权限索引、登录轮询、
 * 持久化与生命周期全部由内核负责。
 */
export interface AuthProvider<
  Uses extends AuthUses = [],
  Env extends object = object,
  User = unknown,
> {
  loadSession(ctx: ServiceContextFor<Uses, Env>): Promise<AuthSnapshot<User>>
  revokeSession?(ctx: ServiceContextFor<Uses, Env>): Promise<void>
  requestTicket?(ctx: ServiceContextFor<Uses, Env>): Promise<SigninTicket>
  inspectTicket?(
    ctx: ServiceContextFor<Uses, Env>,
    ticket: string,
  ): Promise<SigninCheckResult>
}

/** 应用级 auth 配置：依赖声明 + 最小协议适配器。 */
export interface AuthConfig<
  Uses extends AuthUses = [],
  Env extends object = object,
  User = unknown,
> {
  readonly uses?: Uses
  readonly provider: AuthProvider<Uses, Env, User>
}

export type AnyAuthConfig = AuthConfig<AuthUses, object, unknown>

type AuthModule = ServiceModule<'auth', AuthService>

const authModules = new WeakMap<object, AuthModule>()

/** 声明一份 auth 配置；在定义期完成形状与成对能力校验。 */
export function defineAuth<
  const Uses extends AuthUses = [],
  Env extends object = object,
  User = unknown,
>(
  config: AuthConfig<Uses, Env, User>,
): AuthConfig<Uses, Env, User> {
  assertAuthConfig(config)
  return config
}

/** 把公开的 auth 配置编译成内部模块；同一份配置在多次装配中保持模块身份一致。 */
export function authModuleOf(config: AnyAuthConfig | undefined): AuthModule | undefined {
  if (config === undefined) return undefined
  const existing = authModules.get(config)
  if (existing !== undefined) return existing

  const provider = config.provider
  const module = defineModule<'service', 'auth', AuthService, AuthUses, object>('service', {
    name: 'auth',
    uses: config.uses ?? [],
    create: (ctx): AuthService => {
      const signin = provider.requestTicket === undefined
        ? undefined
        : {
            applySignin: () => catchIt<SigninTicket, SigninApiError>(
              provider.requestTicket!(ctx),
            ),
            checkStatus: (ticket: string) => catchIt<SigninCheckResult, SigninApiError>(
              provider.inspectTicket!(ctx, ticket),
            ),
          }

      return new DefaultAuthService({
        loader: () => provider.loadSession(ctx),
        ...(provider.revokeSession === undefined
          ? {}
          : { revokeSession: () => provider.revokeSession!(ctx) }),
        ...(signin === undefined ? {} : { signin }),
      })
    },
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
    throw new Error('[web] defineApp 的 modules.auth 不再接受 service：请使用 uses + provider')
  }
  if ('layer' in auth || 'name' in auth || 'kind' in auth) {
    throw new Error('[web] defineApp 的 modules.auth 不接受模块产物：请使用 uses + provider')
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

  const provider = auth.provider
  if (provider === null || typeof provider !== 'object') {
    throw new Error('[web] defineApp 的 modules.auth 缺少 provider 对象')
  }
  if (typeof provider.loadSession !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.provider 缺少 loadSession 函数')
  }
  if (provider.revokeSession !== undefined && typeof provider.revokeSession !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.provider.revokeSession 必须是函数')
  }
  if (provider.requestTicket !== undefined && typeof provider.requestTicket !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.provider.requestTicket 必须是函数')
  }
  if (provider.inspectTicket !== undefined && typeof provider.inspectTicket !== 'function') {
    throw new Error('[web] defineApp 的 modules.auth.provider.inspectTicket 必须是函数')
  }
  if ((provider.requestTicket === undefined) !== (provider.inspectTicket === undefined)) {
    throw new Error('[web] defineApp 的 modules.auth.provider.requestTicket 与 inspectTicket 必须成对声明')
  }
}

/** 创建显式的 auth 路由守卫。 */
export function createAuthGuard(
  config: AnyAuthConfig,
): GuardDefinition<[AuthModule]> {
  const authModule = authModuleOf(config)!

  return defineGuard({
    uses: [authModule] as const,
    run: async (context) => {
      const access = context.match.access
      if (access === undefined || access === 'public') return

      const auth = context.services.auth
      if (auth === undefined) {
        throw new Error('[web] 权限守卫缺少内部 auth service：确认 modules.auth 已通过 defineApp 装配')
      }

      const decision = await auth.authorize(access)
      if (context.signal.aborted) return
      if (decision === 'unauthenticated') {
        throw new AccessDeniedError('unauthenticated', access)
      }
      if (decision === 'denied') {
        throw new AccessDeniedError('denied', access)
      }
    },
  })
}

/** 内核自动追加的权限守卫；业务守卫先执行，鉴权完成后才读取权限快照。 */
export function createConfiguredAuthGuard(config: AnyAuthConfig): Guard {
  return createAuthGuard(config)
}
