import { defineService } from '@taicode/common-core'

import type {
  AuthService,
  AuthVerifyPayload,
  AuthVerifyResult,
  RegisterOpenApiPayload,
} from '../../builtin/auth/index.js'
import type {
  ClientUnit,
  ConfigUnit,
  ServiceContextFor,
  ServiceUnit,
  StoreUnit,
} from '@taicode/common-core'

/** auth 可以依赖的层；由模块图按声明序校验，隐藏 service 排在业务 service 之后。 */
type AuthUse = StoreUnit | ConfigUnit | ClientUnit | ServiceUnit
type AuthUses = readonly AuthUse[]

/**
 * 服务级 auth 适配器。
 *
 * 只提供两个协议动作：校验凭证、上报权限目录。初始化、缓存、生命周期和请求编排全部
 * 由内核负责；需要资源状态的实现把依赖登记在 `uses` 中。
 */
export interface AuthProvider<Uses extends AuthUses = []> {
  verify(
    ctx: ServiceContextFor<Uses>,
    payload: AuthVerifyPayload,
  ): Promise<AuthVerifyResult>
  registerOpenApi?(
    ctx: ServiceContextFor<Uses>,
    payload: RegisterOpenApiPayload,
  ): Promise<void>
}

/** 服务级 auth 配置：依赖声明 + 最小协议适配器。 */
export interface AuthConfig<Uses extends AuthUses = []> {
  readonly uses?: Uses
  readonly provider: AuthProvider<Uses>
}

export type AnyAuthConfig = AuthConfig<AuthUses>

const authServices = new WeakMap<object, ServiceUnit<'auth', AuthService>>()

/** 声明一份 auth 配置；在定义期完成形状校验。 */
export function defineAuth<const Uses extends AuthUses = []>(
  config: AuthConfig<Uses>,
): AuthConfig<Uses> {
  assertAuthConfig(config)
  return config
}

/** 把公开配置编译成内部 service；缓存保证重复装配时模块身份稳定。 */
export function authServiceOf(config: AnyAuthConfig | undefined): ServiceUnit<'auth', AuthService> | undefined {
  if (config === undefined) return undefined
  const existing = authServices.get(config)
  if (existing !== undefined) return existing

  const provider = config.provider as AuthProvider<AuthUses>
  const service = defineService<'auth', AuthService, AuthUses>({
    name: 'auth',
    uses: config.uses ?? [],
    create: (ctx): AuthService => {
      const context = ctx as ServiceContextFor<AuthUses>
      return {
        verify: payload => provider.verify(context, payload),
        registerOpenApi: provider.registerOpenApi === undefined
          ? async () => {
              ctx.log.warn(
                { stage: 'ready', capability: 'auth' },
                '[auth] 未声明 provider.registerOpenApi：跳过权限目录自注册',
              )
            }
          : payload => provider.registerOpenApi!(context, payload),
      }
    },
  }) as ServiceUnit<'auth', AuthService>
  authServices.set(config, service)
  return service
}

/** 在声明期校验 modules.auth；这里不创建实例，也不接受模块工厂产物。 */
export function assertAuthConfig(config: AnyAuthConfig | undefined): void {
  if (config === undefined) return
  if (config === null || typeof config !== 'object') {
    throw new Error('[server] defineServer 的 modules.auth 必须是对象')
  }
  if ('name' in config || 'kind' in config) {
    throw new Error('[server] defineServer 的 modules.auth 不接受模块产物：请使用 uses + provider')
  }
  const provider = config.provider
  if (provider === null || typeof provider !== 'object') {
    throw new Error('[server] defineServer 的 modules.auth 缺少 provider 对象')
  }
  if (typeof provider.verify !== 'function') {
    throw new Error('[server] defineServer 的 modules.auth.provider 缺少 verify 函数')
  }
  if (config.uses !== undefined && !Array.isArray(config.uses)) {
    throw new Error('[server] defineServer 的 modules.auth.uses 必须是数组（没有依赖就省略）')
  }
  if (provider.registerOpenApi !== undefined && typeof provider.registerOpenApi !== 'function') {
    throw new Error('[server] defineServer 的 modules.auth.provider.registerOpenApi 必须是函数')
  }
}
