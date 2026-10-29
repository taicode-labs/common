import { defineServer, startServer } from '../entries.js'

import type { ServerConfig } from '../types.js'

/**
 * N2 §4 的 **19 条负向用例**：这些写法**必须编译失败**，全部由 `tsc --noEmit` 覆盖
 * （**不进**运行期 vitest 断言）。
 *
 * 文件名刻意**不带** `.test.ts`：它由 `tsc --noEmit` 校验，不被 vitest 当作测试文件执行。
 * 每个用例的 `@ts-expect-error` 必须**确有错误**，否则 tsc 会报「未使用」而失败。
 *
 * 说明：`defineServer` 的调用结果一律不用 —— 这些函数只作编译期证据。
 */

 

const identity = { service: 'negative-cases', title: 'Negative Cases', version: '1.0.0' } as const

/** #1 `resources` 看不到 `config` */
export function resourcesCannotSeeConfig(): void {
  defineServer({
    app: identity,
    // @ts-expect-error `config` 不存在于 ResourcesContext
    resources: ({ config }) => ({ config }),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #2 `resources` 看不到 `services` */
export function resourcesCannotSeeServices(): void {
  defineServer({
    app: identity,
    // @ts-expect-error `services` 不存在于 ResourcesContext
    resources: ({ services }) => ({ services }),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #3 `config` 看不到 `services` */
export function configCannotSeeServices(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: (ctx) => {
      // @ts-expect-error `services` 不存在于 ConfigContext
      void ctx.services
      return {}
    },
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #4 `services` 看不到 `services`（禁 service 互依） */
export function servicesCannotSeeServices(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: (ctx) => {
      // @ts-expect-error `services` 不存在于 ServiceContext（禁互依）
      void ctx.services
      return {}
    },
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #5 `routers` 看不到 `resources`（禁绕层直连数据层） */
export function routersCannotSeeResources(): void {
  defineServer({
    app: identity,
    resources: () => ({ database: {} }),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: (ctx) => {
      // @ts-expect-error `resources` 不存在于 RouterContext
      void ctx.resources.database
    },
  })
}

/** #6 `routers` 看不到 `config` */
export function routersCannotSeeConfig(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: (ctx) => {
      // @ts-expect-error `config` 不存在于 RouterContext
      void ctx.config
    },
  })
}

/** #7 service 值声明 `dependsOn` → 该值塌成 `never` */
export function serviceValueCannotDeclareDependsOn(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    // @ts-expect-error `dependsOn` 声明使该值塌成 never
    services: () => ({ a: { dependsOn: ['b'] } }),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #8 service 值是原始类型 → 被拒（防把配置塞进 services） */
export function serviceValueCannotBePrimitive(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    // @ts-expect-error 原始类型值被 ServicesShape 拒绝
    services: () => ({ count: 1 }),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #9 `startServer` 只接受品牌产物，裸 `ServerConfig` 编译失败 */
export function startServerRejectsBareConfig(bare: ServerConfig<unknown, unknown, unknown>): void {
  // @ts-expect-error 缺 `__brand`，不是 Server
  void startServer(bare)
}

/** #10 `app.version` 必填 */
export function appVersionIsRequired(): void {
  defineServer({
    // @ts-expect-error `AppIdentity.version` 必填
    app: { service: 'no-version', title: 'No Version' },
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #11 `cache: false` 静态关闭：键被 `Live<>` 从资源视图剔除 */
export function staticallyDisabledResourceIsRemoved(): void {
  defineServer({
    app: identity,
    resources: () => ({ cache: false as const, database: { query: (): string => '' } }),
    config: (ctx) => {
      // @ts-expect-error `cache: false` 的键已被 `Live<>` 剔除
      void ctx.cache
      return {}
    },
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #12 `config` 看不到 `app` */
export function configCannotSeeApp(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: (ctx) => {
      // @ts-expect-error `app` 不存在于 ConfigContext
      void ctx.app
      return {}
    },
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #13 `middlewares` 看不到 `resources`（中间件禁直连数据层） */
export function middlewaresCannotSeeResources(): void {
  defineServer({
    app: identity,
    resources: () => ({ database: {} }),
    config: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => {
      // @ts-expect-error `resources` 不存在于 MiddlewareContext
      void ctx.resources.database
      return []
    },
    routers: () => undefined,
  })
}

/** #14 `middlewares` 看不到 `env` */
export function middlewaresCannotSeeEnv(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => {
      // @ts-expect-error `env` 不存在于 MiddlewareContext
      void ctx.env
      return []
    },
    routers: () => undefined,
  })
}

/** #15 `services` 看不到 `env`（服务层禁读 env） */
export function servicesCannotSeeEnv(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: (ctx) => {
      // @ts-expect-error `env` 不存在于 ServiceContext
      void ctx.env.DATABASE_URL
      return {}
    },
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #16 `config` 看不到 `registerClassifyError`（resources 槽位专属能力） */
export function configCannotRegisterClassifyError(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: (ctx) => {
      // @ts-expect-error `registerClassifyError` 是 resources 槽位专属能力
      void ctx.registerClassifyError
      return {}
    },
    services: () => ({}),
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #17 `services` 看不到 `registerClassifyError`（resources 槽位专属能力） */
export function servicesCannotRegisterClassifyError(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: (ctx) => {
      // @ts-expect-error `registerClassifyError` 是 resources 槽位专属能力
      void ctx.registerClassifyError
      return {}
    },
    middlewares: () => [],
    routers: () => undefined,
  })
}

/** #18 `middlewares` 看不到 `registerClassifyError`（resources 槽位专属能力） */
export function middlewaresCannotRegisterClassifyError(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => {
      // @ts-expect-error `registerClassifyError` 是 resources 槽位专属能力
      void ctx.registerClassifyError
      return []
    },
    routers: () => undefined,
  })
}

/** #19 `routers` 看不到 `registerClassifyError`（resources 槽位专属能力） */
export function routersCannotRegisterClassifyError(): void {
  defineServer({
    app: identity,
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: (ctx) => {
      // @ts-expect-error `registerClassifyError` 是 resources 槽位专属能力
      void ctx.registerClassifyError
    },
  })
}
