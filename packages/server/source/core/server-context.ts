import type { ServerContext } from './types.js'

/**
 * `ServerContext` 的根实例挂载：core 与标准插件之间**唯一**的桥。
 *
 * 不从包出口导出：业务在 `assemble` 里拿到的 `ctx` 是现成的闭包，不需要再从 `app`
 * 上把它读回来。标准插件（`source/plugins/*`）是普通 Fastify 插件，拿不到业务闭包里的
 * `ctx`，所以才需要这枚 Symbol 作为侧表；core 只负责挂，插件层负责读。
 */

const SERVER_CONTEXT = Symbol.for('taicode.server/context')

/**
 * 把本次装配的 `ServerContext` 挂到**根实例**上（`runAssemble` 在调用业务 `assemble` 之前做）。
 *
 * 存在的理由是标准插件预设：`installStandardPlugins()` 以普通 Fastify 插件的形式注册内置插件，
 * 插件函数拿不到业务闭包里的 `ctx`，所以框架把 `ctx` 挂在实例上供它们读取。
 *
 * 挂载用 Symbol（不装饰 `app`）：不参与 `Object.keys`、不进类型增强、也不会和业务自己的
 * `decorate` 撞名。插件经 `fastify-plugin` 跳过封装，拿到的就是根实例，读得到这枚 Symbol。
 */
export function attachServerContext(app: unknown, ctx: ServerContext<unknown, unknown, unknown>): void {
  Object.defineProperty(app, SERVER_CONTEXT, { value: ctx, enumerable: false, configurable: true })
}

/** 读取根实例上的 `ServerContext`；没挂载（不是本框架装配的实例）时抛错。 */
export function readServerContext(app: unknown): ServerContext<unknown, unknown, unknown> {
  const ctx = (app as Record<symbol, ServerContext<unknown, unknown, unknown> | undefined> | undefined)?.[SERVER_CONTEXT]
  if (!ctx) {
    throw new Error('[server-context] 读不到 ServerContext：标准插件只能由框架装配流程在 `defineServer` 实例上安装')
  }
  return ctx
}