import { start } from '@taicode/common-base/app'

import { attachSignalHandlers } from './api/signal.js'
import { CLEANABLE_ENVS } from './env.js'
import { discoverTestDataModules, loadTestData } from './test-support/testdata.js'

import type { AnyModule, AppDefinition, AppHandle, AppLogger, LayerPolicy } from '@taicode/common-base/app'
import type { AppInstance } from './fastify.js'
import type { CoreHandle } from './framework/core.js'
import type { ServerIdentity } from './identity.js'
import type { LoggerLike } from './logger.js'

/** 默认监听地址 */
const DEFAULT_HOST = '0.0.0.0'

export interface StartServerOptions {
  /** 服务身份块：`fastify:plugin` / `fastify:router` 层的输入 */
  readonly identity: ServerIdentity
  /** 是否真正监听端口；默认 `true`。测试传 `false` 后用 `values.fastify.inject()` */
  readonly listen?: boolean
  /** 监听地址；默认 `0.0.0.0` */
  readonly host?: string
  /** 监听端口；默认读 `process.env.API_PORT`（`0` = 内核分配空闲端口） */
  readonly port?: number
  /** 装配期日志；绑定后转发到 `values.fastify.log` */
  readonly log?: AppLogger
}

/** `startServer()` 的产物：模块值 + 分类器 + 生命周期 */
export interface ServerHandle<Modules extends readonly AnyModule[]> {
  readonly values: AppHandle<Modules>['values']
  readonly classifiers: AppHandle<Modules>['classifiers']
  /** 仅测试使用：按装配序调用各模块的 `clean()` */
  clean(): Promise<void>
  /** 逆序释放全部模块（含 `fastify.close()`）；可重复调用 */
  close(): Promise<void>
}

/**
 * 启动一个已装配的 app：跑模块生命周期 → 装错误分类器 → `ready()` → 测试数据 → listen / 信号。
 *
 * 执行序：
 *
 * ```
 * start(modules) → 分类器写入 core → ready() → testdata（可清理环境）→ listen / 信号
 * ```
 *
 * - **测试数据在 `listen` 之前**：端口一旦对外，数据必须已经在位。
 * - `listen: false` 时完全不碰端口与信号处理器，`values.fastify` 用 `inject()` 即可发请求。
 * - 中途失败按 `start()` 已初始化的模块逆序释放，原始错误照常抛给调用方。
 */
export async function startServer<Layers extends LayerPolicy, Modules extends readonly AnyModule[], Inputs extends Record<string, unknown>>(app: AppDefinition<Layers, Modules, Inputs>, options: StartServerOptions): Promise<ServerHandle<Modules>> {
  const log = createForwardingLogger(options.log)
  const shouldListen = options.listen !== false

  const handle = await start(app, {
    log,
    inputs: { identity: options.identity } as never,
  })

  try {
    const values = handle.values as Record<string, unknown>

    // 之后所有日志都走 pino（requestId、序列化与装配期同一路）
    const instance = resolveAppInstance(values)
    if (instance !== undefined) {
      log.bind(instance.log as unknown as LoggerLike)
    }

    const core = values.core as CoreHandle | undefined
    core?.setClassifiers(handle.classifiers)

    if (instance === undefined) {
      if (shouldListen) {
        throw new Error('[server] 装配里没有 fastify 实例（fastify / core 模块）：无法 listen')
      }
    } else {
      await instance.ready()
      await loadTestDataIfCleanable(values, log)

      if (shouldListen) {
        await instance.listen({
          host: options.host ?? DEFAULT_HOST,
          port: options.port ?? resolvePort(),
        })
      }
    }

    let detach = (): void => {}
    let closed = false
    const close = async (): Promise<void> => {
      if (closed) {
        return
      }
      closed = true
      detach()
      await handle.dispose()
    }

    if (shouldListen && instance !== undefined) {
      detach = attachSignalHandlers(close, log)
    }

    return {
      values: handle.values,
      classifiers: handle.classifiers,
      clean: () => handle.clean(),
      close,
    }
  } catch (error) {
    try {
      await handle.dispose()
    } catch (disposeError) {
      log.error({ error: disposeError }, '[server] 启动失败后的释放流程出错（原始错误照常抛出）')
    }
    throw error
  }
}

/**
 * 转发 logger：`start()` 之前模块只能拿到这个对象，`values.fastify` 出现后再切到 pino。
 *
 * 内核只保证 `debug` / `error`；`info` / `warn` 在绑定前直接丢弃——它们只可能来自装配期，
 * 那时候根本没有 request 级上下文，丢掉的只是「启动中」这类进度日志。
 */
interface ForwardingLogger extends LoggerLike {
  bind(target: LoggerLike): void
}

function createForwardingLogger(fallback: AppLogger | undefined): ForwardingLogger {
  let target: LoggerLike | undefined

  const emit = (level: keyof LoggerLike) => (obj: unknown, message?: string): void => {
    if (target !== undefined) {
      target[level](obj, message)
      return
    }
    if (level === 'debug') {
      fallback?.debug(obj, message)
    } else if (level === 'error') {
      fallback?.error(obj, message)
    }
  }

  return {
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
    bind(next): void {
      target = next
    },
  }
}

/** HTTP 实例：`core` 的 value 带 `fastify`；只装 `fastify` 模块时 value 就是实例本身 */
function resolveAppInstance(values: Record<string, unknown>): AppInstance | undefined {
  const core = values.core as { fastify?: AppInstance } | undefined
  if (core?.fastify !== undefined) {
    return core.fastify
  }
  return values.fastify as AppInstance | undefined
}

function resolvePort(): number {
  const raw = process.env.API_PORT ?? ''
  const parsed = Number(raw)
  // `0` 是合法值：交给内核分配空闲端口（测试与多实例本地调试都靠它，而不是靠「不监听」开关）
  if (raw === '' || !Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`[server] API_PORT is required to listen (got "${raw}")`)
  }
  return parsed
}

/** 只在可清理环境装载 `testdata/`；生产静默跳过（没有东西需要失败） */
async function loadTestDataIfCleanable(values: Record<string, unknown>, log: LoggerLike): Promise<void> {
  const env = values.env as { ENV?: string } | undefined
  if (env === undefined || !CLEANABLE_ENVS.includes(env.ENV ?? '')) {
    return
  }

  const units = await discoverTestDataModules()
  if (units.length === 0) {
    return
  }

  await loadTestData({ ctx: { values, log } })
}
