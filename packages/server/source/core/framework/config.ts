import { createConfigAccess, provideConfig } from '../runtime/config.js'
import { defineModule } from '../runtime/layers.js'

import type { AnyModule, DepsView } from '@taicode/common-base/app'
import type { AppEnv } from '../env.js'
import type { LoggerLike } from '../logger.js'
import type { EnvModule } from './env.js'

/** `config` 自动更新的默认间隔（毫秒）。用「分钟级节拍 + 原子替换」，不是缓存 TTL 语义。 */
export const DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000

/** `config` 模块 setup 里 `load` 拿到的上下文 */
export interface ConfigLoadContext<Env = object, Stores extends readonly AnyModule[] = readonly []> {
  readonly env: AppEnv<Env>
  readonly stores: DepsView<Stores>
  readonly log: LoggerLike
}

export interface ConfigModuleOptions<Config, Env = object, Stores extends readonly AnyModule[] = readonly []> {
  readonly env: EnvModule<Env>
  /** 参与本次装配的存储模块；它们的值以模块名出现在 `load` 的 `stores` 里 */
  readonly stores?: Stores
  /** 拉取一份配置；返回值的引用被整体替换，消费者通过活视图读到最新一份 */
  readonly load: (ctx: ConfigLoadContext<Env, Stores>) => Awaited<Config> | Promise<Awaited<Config>>
  /** 自动刷新间隔（毫秒）；`<= 0` 关闭自动刷新。默认 60s */
  readonly refreshIntervalMs?: number
}

/**
 * `config` 模块：首次 `load` 后暴露**活视图**，`init` 启动自动刷新，`dispose` 清定时器。
 *
 * **失败语义 fail-open**：刷新抛错时保留上一份配置、只 `log.error`——配置源短暂不可用
 * （库在切换、网络抖动）不应该让整个进程退化成「没有配置」。启动期首次加载失败仍然**抛**：
 * 那时没有任何「上一份」可留，带着半份配置开门更糟。
 *
 * 定时器 `unref()`，单独跑脚本时不会因为它在跑而吊住事件循环。
 */
export function createConfigModule<Config, Env = object, const Stores extends readonly AnyModule[] = readonly []>(options: ConfigModuleOptions<Config, Env, Stores>) {
  const stores = (options.stores ?? []) as unknown as Stores

  return defineModule('config', {
    name: 'config',
    dependencies: [options.env, ...stores] as [EnvModule<Env>, ...Stores],
    setup: async ({ deps, log }) => {
      const access = createConfigAccess<Config>()

      const load = async (): Promise<void> => {
        const { env, ...storeValues } = deps as unknown as { env: AppEnv<Env> } & Record<string, unknown>
        const config = await options.load({ env, stores: storeValues as unknown as DepsView<Stores>, log })
        // 引用级整体替换：读到的永远是「上一次成功的完整值」，不存在读到半份的窗口
        provideConfig(access, config)
      }

      await load()

      let timer: ReturnType<typeof setInterval> | undefined

      return {
        value: access.view,
        init: () => {
          const intervalMs = options.refreshIntervalMs ?? DEFAULT_CONFIG_REFRESH_INTERVAL_MS
          if (intervalMs <= 0) {
            return
          }
          timer = setInterval(() => {
            void load().catch((error: unknown) => {
              log.error({ error }, '[config] refresh failed: keep previous value')
            })
          }, intervalMs)
          timer.unref()
        },
        dispose: () => {
          if (timer !== undefined) {
            clearInterval(timer)
            timer = undefined
          }
        },
      }
    },
  })
}
