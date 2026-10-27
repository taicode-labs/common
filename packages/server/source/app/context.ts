import { SystemError } from './errors.js'

import type { Disposer } from '@taicode/common-base'
import type { FastifyInstance } from 'fastify'
import type { ConfigEnv } from './env.js'
import type {
  BaseContext,
  ConfigContext,
  Live,
  LoggerLike,
  ServiceContext,
  SetupContext,
  ShutdownContext,
} from './types.js'

/**
 * 统一 `ctx` 的运行时构造（设计 §6）。
 *
 * `ctx` 是**同一个对象的分阶段视图**：这里构造一个承载全部字段的运行时对象。
 * 配置**不再以快照字段暴露**：`readConfig(key)` 每次调用都从 `ConfigStore` 现读最新值
 * （Redis 失效通道触发的重载后立即生效）；`services`（阶段相关）用 getter 暴露。
 */

/** 配置快照容器（设计 §3.1 ②：框架负责调用、刷新、失效与关闭） */
export class ConfigStore<Config> {
  private snapshot: Config | undefined
  private readonly listeners = new Set<(next: Config) => void>()

  public constructor(private readonly log: LoggerLike) {}

  /**
   * 读取**最新**快照中的某个键（设计 §6 / §10-10）。
   *
   * **每次调用现读**（Redis 失效通道触发的重载后立即可见），不得缓存返回值；
   * 快照未就绪（`generateOpenApi` 路径不调 `loadConfig`）时抛 `SystemError('CONFIG_UNAVAILABLE')`。
   */
  public read<Key extends keyof Config>(key: Key): Config[Key] {
    const snapshot = this.snapshot
    if (snapshot === undefined || snapshot === null) {
      throw new SystemError(
        'CONFIG_UNAVAILABLE',
        undefined,
        '配置尚未就绪（generateOpenApi 路径不调用 loadConfig）：任何单元不得在构造期读配置（规则 B）',
      )
    }
    return snapshot[key]
  }

  /** 首次装载（不触发变更通知） */
  public init(value: Config): void {
    this.snapshot = value
  }

  /** 刷新：值与上次不同才通知订阅者 */
  public refresh(next: Config): void {
    const previous = this.snapshot
    this.snapshot = next
    if (previous !== undefined && isSameConfig(previous, next)) {
      return
    }
    for (const listener of this.listeners) {
      try {
        listener(next)
      } catch (error) {
        this.log.error({ error }, '[config] onConfigChange listener failed')
      }
    }
  }

  /** 订阅刷新（返回退订函数） */
  public subscribe(listener: (next: Config) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 关闭步 `unsubscribeConfig`：清空订阅（失效通道由 boot 负责） */
  public clear(): void {
    this.listeners.clear()
  }
}

function isSameConfig(previous: unknown, next: unknown): boolean {
  if (previous === next) {
    return true
  }
  try {
    return JSON.stringify(previous) === JSON.stringify(next)
  } catch {
    return false
  }
}

export interface ServiceContextRefs<Setup, Config> {
  app: FastifyInstance
  log: LoggerLike
  service: string
  /** `setup(ctx)` 返回的资源包（已贴到每个阶段的 ctx 上） */
  setup: Live<Setup>
  disposer: Disposer
  version: string
  configStore: ConfigStore<Config>
  /** services 阶段相关：`services` 构造期未就绪；`middlewares` 构造期已就绪 */
  servicesRef: { current: unknown }
}

/**
 * 运行时镜像 `Live<T>`：剔除值为 `false` 的键（编译期静态关闭）。
 *
 * 资源包里写 `telemetry: false` 时，`ctx` 上**既没有**这个键的类型，也**没有**它的运行时值。
 */
export function liveResources(setup: object): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(setup)) {
    if (value !== false) {
      result[key] = value
    }
  }
  return result
}

/** 构造 `middlewares` / `services` / `routers` / `onReady` 共用的 `ServiceContext` */
export function createServiceContext<Setup, Config>(
  refs: ServiceContextRefs<Setup, Config>,
): ServiceContext<Setup, Config> {
  const ctx = {
    // 资源包先展开；框架字段后写 → 碰撞时框架字段胜出
    ...liveResources(refs.setup),
    app: refs.app,
    log: refs.log,
    service: refs.service,
    readConfig: <Key extends keyof Config>(key: Key): Config[Key] => refs.configStore.read(key),
    disposer: refs.disposer,
    version: refs.version,
    get services() {
      return refs.servicesRef.current
    },
    onConfigChange: (listener: (next: Config) => void) => refs.configStore.subscribe(listener),
  }
  return ctx as ServiceContext<Setup, Config>
}

/** `SetupContext` 运行时构造入参 */
export interface SetupContextParams {
  log: LoggerLike
  env: ConfigEnv
  service: string
  disposer: Disposer
}

/** 构造 `setup(ctx)` 的入参视图：只含引导期确实存在的框架设施 */
export function createSetupContext(params: SetupContextParams): SetupContext {
  return {
    log: params.log,
    env: params.env,
    service: params.service,
    disposer: params.disposer,
  }
}

/** `createConfigContext` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface ConfigContextParams<Setup> {
  log: LoggerLike
  env: ConfigEnv
  service: string
  /** `setup(ctx)` 返回的资源包 */
  setup: Live<Setup>
  disposer: Disposer
}

/** 构造 `loadConfig(ctx)` 的入参视图（设计 §3.1 ② / §6）：**不含** `config` / `services` / `app` */
export function createConfigContext<Setup>(params: ConfigContextParams<Setup>): ConfigContext<Setup> {
  return {
    // 资源包先展开；框架字段后写 → 碰撞时框架字段胜出
    ...liveResources(params.setup),
    log: params.log,
    env: params.env,
    service: params.service,
    disposer: params.disposer,
  } as ConfigContext<Setup>
}

/** `createShutdownContext` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface ShutdownContextParams {
  ctx: BaseContext<unknown, unknown>
  services: unknown
}

/** 构造关闭阶段视图（设计 §7.3）：`StartServerOptions.shutdown` 整体覆盖时传入 */
export function createShutdownContext(params: ShutdownContextParams): ShutdownContext {
  return { ...params.ctx, services: params.services }
}
