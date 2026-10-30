import { SystemError } from '@taicode/common-base'

import type { Disposer } from '@taicode/common-base'
import type { ConfigEnv } from '../env.js'
import type {
  AppInstance,
  ClientsContext,
  ClientsView,
  ConfigContext,
  ErrorClassifier,
  LoggerLike,
  MiddlewareContext,
  ResourcesContext,
  ResourcesView,
  RouterContext,
  ServiceContext,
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

/** 客户端包的运行时镜像（口径与 `liveResources` 完全一致，另立一名只为调用处可读） */
export function liveClients(clients: object): Record<string, unknown> {
  return liveResources(clients)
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
  /** 收集器：`buildResources` 注入，把各资源注册的分类器按注册顺序收起来 */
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

/** `clients(ctx)` 入参（与 `services` 同依赖集：`resources` + `config`） */
export interface ClientsContextParams<R, C> {
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<R>
  holder: ConfigHolder<C>
}

export function createClientsContext<R, C>(params: ClientsContextParams<R, C>): ClientsContext<R, C> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    get config(): Awaited<C> {
      return requireConfig(params.holder)
    },
  }
}

/** `services(ctx)` 入参 */
export interface ServiceContextParams<R, C, CL> {
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<R>
  holder: ConfigHolder<C>
  clients: ClientsView<CL>
}

export function createServiceContext<R, C, CL>(params: ServiceContextParams<R, C, CL>): ServiceContext<R, C, CL> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    clients: params.clients,
    get config(): Awaited<C> {
      return requireConfig(params.holder)
    },
  }
}

/** `middlewares(ctx)` 入参 */
export interface MiddlewareContextParams<C, S, CL> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<S>
  holder: ConfigHolder<C>
  clients: ClientsView<CL>
}

export function createMiddlewareContext<C, S, CL>(params: MiddlewareContextParams<C, S, CL>): MiddlewareContext<C, S, CL> {
  return {
    app: params.app,
    log: params.log,
    disposer: params.disposer,
    services: params.services,
    clients: params.clients,
    get config(): Awaited<C> {
      return requireConfig(params.holder)
    },
  }
}

/** `routers(ctx)` 入参 */
export interface RouterContextParams<S, CL> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<S>
  clients: ClientsView<CL>
}

export function createRouterContext<S, CL>(params: RouterContextParams<S, CL>): RouterContext<S, CL> {
  return {
    app: params.app,
    log: params.log,
    disposer: params.disposer,
    services: params.services,
    clients: params.clients,
  }
}
