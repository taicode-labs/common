import { Disposer } from '@taicode/common-base'

import { registerCore, registerDocumentCore, createDocumentFastify, createFastify } from '../assemble.js'
import { registerSystemRoutes } from '../modules/system-routes/index.js'
import {
  createConfigContext,
  createConfigHolder,
  createMiddlewareContext,
  createResourcesContext,
  createRouterContext,
  createServiceContext,
  liveResources,
  readConfigKey,
  requireConfig,
} from './context.js'
import {
  CONFIG_STAGE,
  disposeServices,
  disposeStage,
  MIDDLEWARES_LOG_STAGE,
  MIDDLEWARES_STAGE,
  middlewareUnitName,
  RESOURCES_STAGE,
  ROUTERS_STAGE,
  SERVICES_STAGE,
} from './lifecycle.js'
import { runShutdown } from './shutdown.js'

import type { ConfigHolder } from './context.js'
import type { ConfigEnv } from '../env.js'
import type { AppInstance, ErrorClassifier, LoggerLike, ResourcesView, Server } from '../types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 装配**步料**（不是装配流程）。
 *
 * `startServer` / `generateOpenApi` 各自在 `start.ts` / `openapi.ts` 里写明自己的步序——
 * 这里只放「一步」的实现，**不含任何 `phase` / `mode` / 跳过集**。哪个入口跑哪几步，
 * 在入口文件里一眼可见，不需要在数据结构和分支之间来回对照。
 */

/** 每个阶段一个 `Disposer`（创建与释放同处一地；关闭时按阶段逆序 flush） */
export interface StageDisposers {
  resources: Disposer
  config: Disposer
  services: Disposer
  middlewares: Disposer
  routers: Disposer
}

/** 一次装配的**运行期上下文**（步料之间传递的、不放公共类型里的东西） */
export interface BootContext<R, C, S> {
  server: Server<R, C, S>
  env: ConfigEnv
  /** 原生 Fastify 实例（对外返回的就是它） */
  app: FastifyInstance
  /** 同一实例的框架视图（`request.ctx` 等类型增强的载体） */
  instance: AppInstance
  log: LoggerLike
  /** 身份块的 `service`（日志标签用） */
  service: string
  /** `config` 槽位产物持有者（出 spec 路径留空 → `ctx.config` 读到即抛） */
  holder: ConfigHolder<C>
  disposers: StageDisposers
}

/** 建 app + 五个阶段 `Disposer`（两个入口的**第一步**，内容完全相同） */
export function createBootContext<R, C, S>(server: Server<R, C, S>, env: ConfigEnv): BootContext<R, C, S> {
  return buildContext(server, env, createFastify(env))
}

/**
 * 出文档用的上下文：**同一个 `BootContext` 形状，但实例是最小 Fastify**（无 logger /
 * 无 requestId / 无 trustProxy，见 `createDocumentFastify`）。
 *
 * 形状不变是刻意的——`buildResources` / `buildServices` / `registerRouters` 这些单步实现
 * 因此**不需要知道自己在哪个入口跑**，轻量只体现在「实例怎么造」和「跑哪几步」上。
 */
export function createDocumentContext<R, C, S>(server: Server<R, C, S>, env: ConfigEnv): BootContext<R, C, S> {
  return buildContext(server, env, createDocumentFastify())
}

function buildContext<R, C, S>(server: Server<R, C, S>, env: ConfigEnv, app: FastifyInstance): BootContext<R, C, S> {
  const log = app.log

  return {
    server,
    env,
    app,
    instance: app as unknown as AppInstance,
    log,
    service: server.app.service,
    holder: createConfigHolder<C>(),
    disposers: {
      resources: new Disposer({ log, label: 'resources' }),
      config: new Disposer({ log, label: 'config' }),
      services: new Disposer({ log, label: 'services' }),
      middlewares: new Disposer({ log, label: 'middlewares' }),
      routers: new Disposer({ log, label: 'routers' }),
    },
  }
}

/**
 * 取**已加载**配置的访问器（框架内置单元消费配置的唯一入口）。
 *
 * 出 spec 路径下 `holder.current` 为 `undefined`，读到即抛 `CONFIG_UNAVAILABLE`——
 * 「构造期不得读配置」因此有运行期护栏，而不只是文档约定。
 */
export function createConfigReader<C>(holder: ConfigHolder<C>): (key: string) => unknown {
  return (key: string): unknown => readConfigKey(requireConfig(holder), key)
}

/**
 * 把各资源通过 `ctx.registerClassifyError` 注册的分类器合成单个分类器。
 *
 * 范式：**一个资源一个分类器，各管各的错误域**（认领不了就返回 `null` 交给下一个）。
 * 零个 → `undefined`（响应层落 `UNKNOWN_ERROR` 兜底）；一个 → 原样返回；多个 → 按注册
 * 顺序串成链，返回第一个非 `null`（短路）。
 */
function combineClassifiers(classifiers: ErrorClassifier[]): ErrorClassifier | undefined {
  if (classifiers.length === 0) {
    return undefined
  }
  if (classifiers.length === 1) {
    return classifiers[0]
  }
  return (error: unknown) => {
    for (const classifier of classifiers) {
      const result = classifier(error)
      if (result !== null) {
        return result
      }
    }
    return null
  }
}

export interface ResourceBuildResult<R> {
  /** 剔除了「编译期静态关闭」（值为 `false`）的键 */
  resources: ResourcesView<R>
  /** 各资源注册的分类器合成结果（零个 = `undefined`） */
  classifyResourceError: ErrorClassifier | undefined
}

/** `resources(ctx)`：**只构造、不建连**（两个入口都执行） */
export async function buildResources<R, C, S>(ctx: BootContext<R, C, S>): Promise<ResourceBuildResult<R>> {
  const classifiers: ErrorClassifier[] = []

  const built = (await ctx.server.resources(
    createResourcesContext({
      env: ctx.env,
      log: ctx.log,
      disposer: ctx.disposers.resources,
      registerClassifyError: (classifier) => {
        classifiers.push(classifier)
      },
    }),
  )) as R

  return {
    resources: liveResources(built as object) as ResourcesView<R>,
    classifyResourceError: combineClassifiers(classifiers),
  }
}

/**
 * core 装配：`identity` → `schema`（+ 路由契约守卫）→ `requestContext` → `cookie` →
 * `response` → `openapi` → `requestId` 回吐。
 *
 * 仅运行期入口执行——它装的是「请求怎么被处理」，构建期没有请求。
 */
export async function registerCoreStep<R, C, S>(ctx: BootContext<R, C, S>, classifyResourceError?: ErrorClassifier): Promise<void> {
  await registerCore(ctx.app, {
    identity: ctx.server.app,
    env: ctx.env,
    classifyResourceError,
    readConfig: createConfigReader(ctx.holder),
  })
}

/**
 * **文档 core** 装配：`identity` → `schema`（+ 路由契约守卫）→ `openapi`。
 *
 * 只装「把 zod schema 转成 OpenAPI 文档」所需的四件事。`requestContext` / `cookie` /
 * `response` / `requestId` 不装：它们影响的是请求怎么被处理，而构建期一条请求都不会发。
 * 守卫仍必须在——文档就是权限目录（§10-26）。
 */
export async function registerDocumentCoreStep<R, C, S>(ctx: BootContext<R, C, S>): Promise<void> {
  await registerDocumentCore(ctx.app, { identity: ctx.server.app })
}

/** `config(ctx)`：**仅运行期**（出 spec 路径不跑） */
export async function buildConfig<R, C, S>(ctx: BootContext<R, C, S>, resources: ResourcesView<R>): Promise<void> {
  ctx.holder.current = (await ctx.server.config(
    createConfigContext({ env: ctx.env, log: ctx.log, disposer: ctx.disposers.config, resources }),
  )) as Awaited<C>
}

/** `services(ctx)`：**只构造**（两个入口都执行；`init()` 由调用方决定跑不跑） */
export async function buildServices<R, C, S>(ctx: BootContext<R, C, S>, resources: ResourcesView<R>): Promise<Awaited<S>> {
  return ctx.server.services(
    createServiceContext({ log: ctx.log, disposer: ctx.disposers.services, resources, holder: ctx.holder }),
  ) as Awaited<S>
}

/** `middlewares(ctx)`：按**对象键序**逐个 `register(app)`（两个入口都执行） */
export async function registerMiddlewares<R, C, S>(ctx: BootContext<R, C, S>, services: Awaited<S>): Promise<void> {
  const middlewares = ctx.server.middlewares(
    createMiddlewareContext({
      app: ctx.instance,
      log: ctx.log,
      disposer: ctx.disposers.middlewares,
      services,
      holder: ctx.holder,
    }),
  )

  for (const [name, middleware] of Object.entries(middlewares)) {
    await middleware(ctx.instance)
    ctx.log.debug(
      { service: ctx.service, unit: middlewareUnitName(ctx.service, name), stage: MIDDLEWARES_LOG_STAGE },
      '[middleware] registered',
    )
  }
}

/** 框架内置系统路由（`/` / `/health` / `/system/health` / `/system/openapi` / `/system/info`） */
export function registerSystemRoutesStep<R, C, S>(ctx: BootContext<R, C, S>, services: Awaited<S>): void {
  registerSystemRoutes(ctx.instance, {
    identity: ctx.server.app,
    services: services as Record<string, unknown>,
    readConfig: createConfigReader(ctx.holder),
  })
}

/** `routers(ctx)`：业务路由（两个入口都执行——文档与权限目录都从这里来） */
export async function registerRouters<R, C, S>(ctx: BootContext<R, C, S>, services: Awaited<S>): Promise<void> {
  await ctx.server.routers(
    createRouterContext({ app: ctx.instance, log: ctx.log, disposer: ctx.disposers.routers, services }),
  )
}

/**
 * 出文档路径传给路由槽位的 `services` 占位。
 *
 * 文档**只由路由声明决定**，所以出 spec 既不构造、也不 `init` 业务单元。这依赖一条契约：
 * `routers` / 系统路由在**注册期不得读取 `services`**，只能把它捕获进 handler、在**请求期**
 * 使用——构建期一条请求都不会发，因此这个空对象永远不会被读到（与规则 B「构造期不得
 * 查库 / 建连 / 发请求」同类）。
 */
const DOCUMENT_SERVICES: Record<string, unknown> = Object.freeze({})

/** 系统路由（出文档路径：不构造 `services`） */
export function registerDocumentSystemRoutesStep<R, C, S>(ctx: BootContext<R, C, S>): void {
  registerSystemRoutesStep(ctx, DOCUMENT_SERVICES as unknown as Awaited<S>)
}

/** 业务路由（出文档路径：不构造 `services`；这是文档内容的**唯一**业务来源） */
export async function registerDocumentRoutersStep<R, C, S>(ctx: BootContext<R, C, S>): Promise<void> {
  await registerRouters(ctx, DOCUMENT_SERVICES as unknown as Awaited<S>)
}

/**
 * 关闭流程（固定六步，顺序写在 `shutdown.ts` 里，不可覆盖）。
 *
 * 由 `onClose` 钩子触发；spec 入口在 `finally` 里 `close()` 同样会走它——
 * 「构造了什么就释放什么」，构建脚本不再留下未释放的资源。
 */
export function buildShutdownFlow<R, C, S>(ctx: BootContext<R, C, S>, services: Awaited<S>): () => Promise<void> {
  return async (): Promise<void> => {
    await runShutdown(
      {
        flushRouters: () => disposeStage({ service: ctx.service, log: ctx.log, stage: ROUTERS_STAGE, disposer: ctx.disposers.routers }),
        flushMiddlewares: () =>
          disposeStage({ service: ctx.service, log: ctx.log, stage: MIDDLEWARES_STAGE, disposer: ctx.disposers.middlewares }),
        flushServices: () =>
          disposeStage({ service: ctx.service, log: ctx.log, stage: SERVICES_STAGE, disposer: ctx.disposers.services }),
        disposeServices: () => disposeServices({ service: ctx.service, log: ctx.log, services: services as Record<string, unknown> }),
        flushConfig: () => disposeStage({ service: ctx.service, log: ctx.log, stage: CONFIG_STAGE, disposer: ctx.disposers.config }),
        flushResources: () =>
          disposeStage({ service: ctx.service, log: ctx.log, stage: RESOURCES_STAGE, disposer: ctx.disposers.resources }),
      },
      ctx.log,
    )
  }
}

/** 把关闭流程挂到 `onClose`（两个入口都挂：谁 `close()` 谁负责释放） */
export function installShutdownHook<R, C, S>(ctx: BootContext<R, C, S>, services: Awaited<S>): void {
  const flow = buildShutdownFlow(ctx, services)
  ctx.app.addHook('onClose', () => flow())
}
