import { SystemError } from '../errors.js'

import type { Disposer } from '@taicode/common-base'
import type { ConfigEnv } from '../env.js'
import type {
  AppInstance,
  ConfigContext,
  ErrorClassifier,
  LoggerLike,
  MiddlewareContext,
  ResourcesContext,
  ResourcesView,
  RouterContext,
  ServiceContext,
  ShutdownContext,
} from '../types.js'

/**
 * 分阶段 ctx 的运行时构造（N1 §2）。
 *
 * 每个槽位拿到的是**字段最小集合**的普通对象；`config` 用 getter 暴露，出 spec 路径
 * （`generateOpenApi` 不跑 `config` 槽位）读到它时抛 `SystemError('CONFIG_UNAVAILABLE')`
 * —— 让「构造期不得读配置」有运行期护栏，而不仅是文档规则。
 */

/** 运行时镜像 `Live<T>`：剔除值为 `false` 的键（编译期静态关闭） */
export function liveResources(resources: object): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(resources)) {
    if (value !== false) {
      result[key] = value
    }
  }
  return result
}

/** `config` 槽位产物持有者（`startServer` 路径写入；出 spec 路径留空） */
export interface ConfigHolder<C> {
  current: Awaited<C> | undefined
}

export function createConfigHolder<C>(): ConfigHolder<C> {
  return { current: undefined }
}

/** 读配置：react 未就绪时抛 `SystemError('CONFIG_UNAVAILABLE')` */
export function requireConfig<C>(holder: ConfigHolder<C>): Awaited<C> {
  if (holder.current === undefined) {
    throw new SystemError(
      'CONFIG_UNAVAILABLE',
      undefined,
      '配置尚未就绪（generateOpenApi 路径不跑 config 槽位）：任何单元不得在构造期读配置',
    )
  }
  return holder.current
}

/** 按**已知键**从配置值里取字段（框架内置单元消费配置的单一入口；不做形状校验） */
export function readConfigKey(config: unknown, key: string): unknown {
  return (config as Record<string, unknown> | undefined)?.[key]
}

/** `resources(ctx)` 入参 */
export interface ResourcesContextParams {
  env: ConfigEnv
  log: LoggerLike
  disposer: Disposer
  /** 收集器：`bootServer` 注入，把各资源注册的分类器按注册顺序收起来 */
  registerClassifyError: (classifier: ErrorClassifier) => void
}

export function createResourcesContext(params: ResourcesContextParams): ResourcesContext {
  return {
    env: params.env,
    log: params.log,
    disposer: params.disposer,
    registerClassifyError: params.registerClassifyError,
  }
}

/** `config(ctx)` 入参 */
export interface ConfigContextParams<R> {
  env: ConfigEnv
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<R>
}

export function createConfigContext<R>(params: ConfigContextParams<R>): ConfigContext<R> {
  return { env: params.env, log: params.log, disposer: params.disposer, resources: params.resources }
}

/** `services(ctx)` 入参 */
export interface ServiceContextParams<R, C> {
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<R>
  holder: ConfigHolder<C>
}

export function createServiceContext<R, C>(params: ServiceContextParams<R, C>): ServiceContext<R, C> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    get config(): Awaited<C> {
      return requireConfig(params.holder)
    },
  }
}

/** `middlewares(ctx)` 入参 */
export interface MiddlewareContextParams<C, S> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<S>
  holder: ConfigHolder<C>
}

export function createMiddlewareContext<C, S>(params: MiddlewareContextParams<C, S>): MiddlewareContext<C, S> {
  return {
    app: params.app,
    log: params.log,
    disposer: params.disposer,
    services: params.services,
    get config(): Awaited<C> {
      return requireConfig(params.holder)
    },
  }
}

/** `routers(ctx)` 入参 */
export interface RouterContextParams<S> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<S>
}

export function createRouterContext<S>(params: RouterContextParams<S>): RouterContext<S> {
  return { app: params.app, log: params.log, disposer: params.disposer, services: params.services }
}

/** 关闭阶段视图入参 */
export interface ShutdownContextParams<R, C, S> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<R>
  holder: ConfigHolder<C>
  services: Awaited<S>
}

export function createShutdownContext<R, C, S>(params: ShutdownContextParams<R, C, S>): ShutdownContext<R, C, S> {
  return {
    app: params.app,
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    get config(): Awaited<C> {
      return requireConfig(params.holder)
    },
    services: params.services,
  }
}
