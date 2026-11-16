import type { ConfigAccess } from '../runtime/context.js'
import type { LoggerLike, SlotView } from '../runtime/types.js'
import type { AppInstance, ServerContext } from '../types.js'

/**
 * **API 层上下文**：把运行时产物交给业务 `assemble`。
 *
 * 与 `runtime/context.ts` 的分界：这里出现 `app` / `AppInstance`，运行时那边没有。
 */

/** `assemble(ctx)` 入参 */
export interface ServerContextParams<Config, Clients, Services> {
  app: AppInstance
  log: LoggerLike
  services: SlotView<Services>
  configAccess: ConfigAccess<Config>
  clients: SlotView<Clients>
  /** 收集器：`runAssemble` 注入，把 ready 后要执行的基线任务按登记序收起来 */
  registerReadyTask: (task: () => Promise<void>) => void
}

export function createServerContext<Config, Clients, Services>(params: ServerContextParams<Config, Clients, Services>): ServerContext<Config, Clients, Services> {
  return {
    app: params.app,
    log: params.log,
    services: params.services,
    clients: params.clients,
    onReady: params.registerReadyTask,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}
