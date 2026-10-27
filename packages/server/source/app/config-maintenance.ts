import type { ConfigStore } from './context.js'
import type { Server, ServiceContext } from './types.js'

/**
 * 配置维护（设计 §3.1 ② / §7.3 第 2 步）：启动加载重试 + 周期刷新 + Redis 失效通道。
 *
 * 刷新参数由框架固定默认，`defineServer` 不提供覆盖面（设计 §10-2）。
 */

/** 框架固定默认：配置刷新周期（`defineServer` 不提供覆盖面，设计 §10-2） */
export const CONFIG_REFRESH_INTERVAL_MS = 60_000
/** 框架固定默认：启动加载重试次数 */
export const CONFIG_LOAD_RETRY_COUNT = 3
/** 框架固定默认：启动加载重试间隔 */
export const CONFIG_LOAD_RETRY_DELAY_MS = 500
/** cache 失效通道后缀（前缀由 `service` 提供，设计 §10-1 说明） */
export const CONFIG_INVALIDATION_CHANNEL_SUFFIX = 'config:invalidate'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** 启动加载 + 固定 3×500ms 重试（设计 §3.1 ②） */
export async function loadConfigWithRetry<Database, Services, Config>(server: Server<Database, Services, Config>, ctx: Parameters<Server<Database, Services, Config>['loadConfig']>[0], log: ServiceContext<Database, Config>['log']): Promise<Config> {
  let lastError: unknown
  for (let attempt = 1; attempt <= CONFIG_LOAD_RETRY_COUNT; attempt += 1) {
    try {
      return await server.loadConfig(ctx)
    } catch (error) {
      lastError = error
      log.warn({ error, attempt }, '[config] loadConfig failed; retrying')
      if (attempt < CONFIG_LOAD_RETRY_COUNT) {
        await delay(CONFIG_LOAD_RETRY_DELAY_MS)
      }
    }
  }
  throw lastError
}

/** `startConfigMaintenance` 入参（参数签名内联对象类型已按 lint 规则外提） */
interface StartConfigMaintenanceParams<Database, Services, Config> {
  enabled: boolean
  server: Server<Database, Services, Config>
  configStore: ConfigStore<Config>
  configContext: Parameters<Server<Database, Services, Config>['loadConfig']>[0]
  log: ServiceContext<Database, Config>['log']
  redisClient?: unknown
}

/** 配置维护：周期刷新（重载）+ Redis 失效通道（设计 §3.1 ② / §7.3 第 2 步） */
export function startConfigMaintenance<Database, Services, Config>(params: StartConfigMaintenanceParams<Database, Services, Config>): () => Promise<void> {
  if (!params.enabled) {
    return async () => {
      params.configStore.clear()
    }
  }

  const refresh = async (): Promise<void> => {
    try {
      const next = await params.server.loadConfig(params.configContext)
      params.configStore.refresh(next)
    } catch (error) {
      params.log.error({ error }, '[config] refresh failed')
    }
  }

  const timer = setInterval(() => {
    void refresh()
  }, CONFIG_REFRESH_INTERVAL_MS)
  timer.unref?.()

  const channel = `${params.server.service}:${CONFIG_INVALIDATION_CHANNEL_SUFFIX}`
  let stopSubscription: (() => Promise<void>) | undefined

  const client = params.redisClient as
    | {
        duplicate?: () => {
          connect?: () => Promise<void>
          subscribe?: (channel: string, listener: () => void) => Promise<unknown>
          unsubscribe?: (channel: string) => Promise<unknown>
          destroy?: () => void
        }
      }
    | undefined

  if (client && typeof client.duplicate === 'function') {
    try {
      const subscriber = client.duplicate()
      void subscriber.connect?.()
      void subscriber.subscribe?.(channel, () => {
        void refresh()
      })
      stopSubscription = async () => {
        await subscriber.unsubscribe?.(channel).catch(() => undefined)
        subscriber.destroy?.()
      }
    } catch (error) {
      params.log.warn({ error }, '[config] redis invalidation channel unavailable')
    }
  }

  return async () => {
    clearInterval(timer)
    params.configStore.clear()
    await stopSubscription?.()
  }
}
