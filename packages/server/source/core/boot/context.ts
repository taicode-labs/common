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

/**
 * `config` 槽位的**读取能力**（不是容器）。
 *
 * 装配期各单元需要的是「能不能读、读到什么」，不是「一个有 `current` 字段的箱子」——
 * 后者把**写入**也一并交给了每个拿到 `BootContext` 的步骤，绕开 `buildConfig` 就能改配置。
 * 因此这里只暴露读：`available`（有没有产出）+ `read()`（读，未产出即抛）。
 *
 * 写入通道是**私有 Symbol**（本文件内、不导出）：调用方连键名都写不出来，只能通过
 * `provideConfig()` 写，而它只被 `buildConfig` 调用。
 */
export interface ConfigAccess<C> {
  /** `config` 槽位是否已产出（出 spec 路径恒为 `false`） */
  readonly available: boolean
  /** 读配置；未产出时抛 `SystemError('CONFIG_UNAVAILABLE')` */
  read(): Awaited<C>
}

const CONFIG_WRITE = Symbol('config.write')

interface WritableConfigAccess<C> extends ConfigAccess<C> {
  [CONFIG_WRITE](value: Awaited<C>): void
}

export function createConfigAccess<C>(): ConfigAccess<C> {
  let value: Awaited<C> | undefined

  const access: WritableConfigAccess<C> = {
    get available(): boolean {
      return value !== undefined
    },
    read(): Awaited<C> {
      if (value === undefined) {
        throw new SystemError(
          'CONFIG_UNAVAILABLE',
          undefined,
          '配置尚未就绪（generateOpenApi 路径不跑 config 槽位）：任何单元不得在构造期读配置',
        )
      }
      return value
    },
    [CONFIG_WRITE](next: Awaited<C>): void {
      value = next
    },
  }

  return access
}

/** 写入 `config` 产物（唯一的写入口：由 `buildConfig` 调用，不在 `BootContext` 上暴露） */
export function provideConfig<C>(access: ConfigAccess<C>, value: Awaited<C>): void {
  const write = (access as WritableConfigAccess<C>)[CONFIG_WRITE]
  if (write === undefined) {
    throw new Error('[config] 非法写入：`ConfigAccess` 只能由 `createConfigAccess()` 产出')
  }
  write(value)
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
  configAccess: ConfigAccess<C>
}

export function createClientsContext<R, C>(params: ClientsContextParams<R, C>): ClientsContext<R, C> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    get config(): Awaited<C> {
      return params.configAccess.read()
    },
  }
}

/** `services(ctx)` 入参 */
export interface ServiceContextParams<R, C, CL> {
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<R>
  configAccess: ConfigAccess<C>
  clients: ClientsView<CL>
}

export function createServiceContext<R, C, CL>(params: ServiceContextParams<R, C, CL>): ServiceContext<R, C, CL> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    clients: params.clients,
    get config(): Awaited<C> {
      return params.configAccess.read()
    },
  }
}

/** `middlewares(ctx)` 入参 */
export interface MiddlewareContextParams<C, S, CL> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<S>
  configAccess: ConfigAccess<C>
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
      return params.configAccess.read()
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
