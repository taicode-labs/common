import fp from 'fastify-plugin'

import type { FastifyPluginAsync, FastifyPluginOptions } from 'fastify'

/**
 * 把标准插件标记为**不封装**（Fastify 的 `skip-override`）。
 *
 * ## 为什么必须有这一步
 *
 * Fastify 的插件默认**封装**：`app.register(plugin)` 会给插件一份子上下文，在子上下文里
 * `addHook` 只对该子上下文内注册的路由生效。而标准插件由预设装在根上下文、业务路由随后
 * 写在根上下文：
 *
 * ```ts
 * await installStandardPlugins(app, ctx)     // 预设内部注册 auth / cors / rateLimit
 * ctx.app.get('/probe', …)                   // ← 必须被 auth 的 preValidation 覆盖
 * ```
 *
 * 若插件被封装，这条路由根本不在插件上下文里，鉴权钩子会**静默失效**。标准插件一律跳过封装
 * （`fastify-plugin` 的语义）。
 *
 * ## 为什么业务自己的插件不受影响
 *
 * 这只作用于本包的三个标准插件；业务在 `assemble` 里注册普通 Fastify 插件时，封装语义原样保留。
 * 业务想让自己写的钩子覆盖全局，直接在 `assemble` 的根实例上 `addHook` 即可，不必经过这里。
 */
export function asGlobalPlugin<Options extends FastifyPluginOptions>(name: string, plugin: FastifyPluginAsync<Options>): FastifyPluginAsync<Options> {
  // `fastify-plugin` 的签名把 options 固定成 `FastifyPluginOptions`；这里只借它的
  // 「不封装」语义，插件的 options 形状由各插件自己声明，因此两侧各做一次类型转换。
  return fp(plugin as unknown as FastifyPluginAsync, { name }) as unknown as FastifyPluginAsync<Options>
}