import { defineService } from '../unit/define.js'

import type { AuthService } from '../../builtin/auth/index.js'
import type {
  ClientUnit,
  ConfigUnit,
  ServiceContextFor,
  ServiceUnit,
  StoreUnit,
} from '../unit/define.js'

/** auth 可以依赖的层；由模块图按声明序校验，隐藏 service 排在业务 service 之后。 */
type AuthUse = StoreUnit | ConfigUnit | ClientUnit | ServiceUnit
type AuthUses = readonly AuthUse[]

/**
 * 服务级 auth 配置。
 *
 * 它是组合根里的普通配置，不是 `defineService` 的产物。框架只在内部把它编译成固定名为
 * `auth` 的隐藏 service，交给内置鉴权插件消费；业务实现应留在独立模块文件。
 */
export interface AuthConfig<Uses extends AuthUses = []> {
  readonly uses?: Uses
  create(ctx: ServiceContextFor<Uses>): AuthService | Promise<AuthService>
  init?(service: AuthService): void | Promise<void>
  dispose?(service: AuthService): void | Promise<void>
}

export type AnyAuthConfig = AuthConfig<AuthUses>

const authServices = new WeakMap<object, ServiceUnit<'auth', AuthService>>()

/** 把公开配置编译成内部 service；缓存保证重复装配时模块身份稳定。 */
export function authServiceOf(config: AnyAuthConfig | undefined): ServiceUnit<'auth', AuthService> | undefined {
  if (config === undefined) return undefined
  const existing = authServices.get(config)
  if (existing !== undefined) return existing

  const service = defineService<'auth', AuthService, AuthUses>({
    name: 'auth',
    uses: config.uses ?? [],
    create: config.create as (ctx: unknown) => AuthService | Promise<AuthService>,
    ...(config.init === undefined
      ? {}
      : { init: config.init as (value: unknown) => void | Promise<void> }),
    ...(config.dispose === undefined
      ? {}
      : { dispose: config.dispose as (value: unknown) => void | Promise<void> }),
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
    throw new Error('[server] defineServer 的 modules.auth 不接受 defineService 产物：请直接声明 uses + create')
  }
  if (typeof config.create !== 'function') {
    throw new Error('[server] defineServer 的 modules.auth 缺少 create 函数')
  }
  if (config.uses !== undefined && !Array.isArray(config.uses)) {
    throw new Error('[server] defineServer 的 modules.auth.uses 必须是数组（没有依赖就省略）')
  }
  if (config.init !== undefined && typeof config.init !== 'function') {
    throw new Error('[server] defineServer 的 modules.auth.init 必须是函数')
  }
  if (config.dispose !== undefined && typeof config.dispose !== 'function') {
    throw new Error('[server] defineServer 的 modules.auth.dispose 必须是函数')
  }
}
