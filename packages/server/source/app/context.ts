import type { Disposer } from '@taicode/common-base'
import type { FastifyInstance } from 'fastify'

import type { RedisCache } from '../redis-cache/index.js'
import type { ConfigEnv } from './env.js'
import type {
  BaseContext,
  ConfigContext,
  LoggerLike,
  RedisHandle,
  ServiceContext,
  ShutdownContext,
} from './types.js'

/**
 * 统一 `ctx` 的运行时构造（设计 §6）。
 *
 * `ctx` 是**同一个对象的分阶段视图**：这里构造一个承载全部字段的运行时对象，
 * `config`（当前快照）与 `services`（阶段相关）用 getter 暴露，保证「读到的永远是最新值」。
 */

/** 配置快照容器（设计 §3.1 ②：框架负责调用、刷新、失效与关闭） */
export class ConfigStore<Config> {
  private snapshot: Config | undefined
  private readonly listeners = new Set<(next: Config) => void>()

  public constructor(private readonly log: LoggerLike) {}

  /** 取当前快照（`ctx.config`） */
  public get current(): Config {
    return this.snapshot as Config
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

  /** 关闭步 `unsubscribeConfig`：清空订阅（定时器 / 失效通道由 boot 负责） */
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

export interface ServiceContextRefs<Config> {
  app: FastifyInstance
  log: LoggerLike
  service: string
  database: unknown
  redis?: RedisHandle
  cache: RedisCache
  disposer: Disposer
  version: string
  configStore: ConfigStore<Config>
  /** services 阶段相关：`services` 构造期未就绪；`middlewares` 构造期已就绪 */
  servicesRef: { current: unknown }
}

/** 构造 `middlewares` / `services` / `routers` / `onReady` 共用的 `ServiceContext` */
export function createServiceContext<Database, Config>(
  refs: ServiceContextRefs<Config>,
): ServiceContext<Database, Config> {
  const ctx = {
    app: refs.app,
    log: refs.log,
    service: refs.service,
    get config() {
      return refs.configStore.current
    },
    database: refs.database as Database,
    redis: refs.redis,
    cache: refs.cache,
    disposer: refs.disposer,
    version: refs.version,
    get services() {
      return refs.servicesRef.current
    },
    onConfigChange: (listener: (next: Config) => void) => refs.configStore.subscribe(listener),
  }
  return ctx as ServiceContext<Database, Config>
}

/** `createConfigContext` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface ConfigContextParams<Database> {
  log: LoggerLike
  env: ConfigEnv
  service: string
  database: Database
  redis?: RedisHandle
  cache: RedisCache
  disposer: Disposer
}

/** 构造 `loadConfig(ctx)` 的入参视图（设计 §3.1 ② / §6）：**不含** `config` / `services` / `app` */
export function createConfigContext<Database>(params: ConfigContextParams<Database>): ConfigContext<Database> {
  return {
    log: params.log,
    env: params.env,
    service: params.service,
    database: params.database,
    redis: params.redis,
    cache: params.cache,
    disposer: params.disposer,
  }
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
