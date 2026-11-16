import { SystemError } from '@taicode/common-base'

import { createDocumentFastify, createFastify, registerCore, registerDocumentCore } from '../assemble.js'
import { installStandardPlugins } from '../../plugins/preset.js'
import { getConfigRefresh } from '../runtime/context.js'
import { createServerContext } from './context.js'
import { registerSystemRoutes } from '../modules/system-routes/index.js'
import { attachServerContext } from '../server-context.js'
import { buildShutdownFlow, createConfigReader, createRuntimeBootContext } from '../runtime/steps.js'

import type { ConfigRefreshChannel } from '../runtime/context.js'
import type { AppEnv, ErrorClassifier, SlotView } from '../runtime/types.js'
import type { RuntimeBootContext, ShutdownUnits } from '../runtime/steps.js'
import type { AppInstance, Server } from '../types.js'
import type { FastifyInstance } from 'fastify'

/**
 * **API 层装配步料**：把运行时产物接到请求入口（当前实现是 Fastify / HTTP）。
 *
 * 与 `runtime/steps.ts` 的分界：这里才出现 `app` / `FastifyInstance`；运行时步骤不 import 本文件。
 */

/**
 * **API 装配上下文**：在运行时上下文之上增加「请求入口」。
 *
 * 当前实现是 Fastify（`app` / `instance`），因此这里是 Fastify 类型唯一进入装配步骤的地方。
 * 换用其它 HTTP 框架或非 HTTP 传输时，新增的是另一个派生上下文与对应的入口步骤，
 * 而不是修改 `RuntimeBootContext`。
 */
export interface ApiBootContext<Stores, Config, Clients, Services, Env> extends RuntimeBootContext<Stores, Config, Clients, Services, Env> {
  server: Server<Stores, Config, Clients, Services, Env>
  /** 原生 Fastify 实例（对外返回的就是它） */
  app: FastifyInstance
  /** 同一实例的框架视图（`request.ctx` 等类型增强的载体） */
  instance: AppInstance
}

/** `app → runtime` 的别名表：只给组合层 / 测试从 API 实例找回运行时，不参与层 1 的逻辑 */
const apiRuntimeAliases = new WeakMap<object, object>()

/** 建 API 实例（Fastify）+ 运行时上下文（两个入口的**第一步**，内容完全相同） */
export function createApiBootContext<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>): ApiBootContext<Stores, Config, Clients, Services, Env> {
  return buildApiBootContext(server, env, createFastify(env))
}

/**
 * 出文档用的上下文：**同一个 `ApiBootContext` 形状，但实例是最小 Fastify**（无 logger /
 * 无 requestId / 无 trustProxy，见 `createDocumentFastify`）。
 *
 * 形状不变是刻意的——`buildStores` / `runAssemble` 这些单步实现
 * 因此**不需要知道自己在哪个入口跑**，轻量只体现在「实例怎么造」和「跑哪几步」上。
 */
export function createDocumentApiBootContext<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>): ApiBootContext<Stores, Config, Clients, Services, Env> {
  return buildApiBootContext(server, env, createDocumentFastify())
}

function buildApiBootContext<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>, app: FastifyInstance): ApiBootContext<Stores, Config, Clients, Services, Env> {
  // 同一对象既是 runtime 键、也是 API 上下文：旁表在 `createRuntimeBootContext` 里按它登记，
  // 因此这里必须原地扩展，而不是 spread 出一个新对象。
  const runtime = createRuntimeBootContext(server, env, app.log)

  const ctx = Object.assign(runtime, {
    server,
    app,
    instance: app as unknown as AppInstance,
  }) as ApiBootContext<Stores, Config, Clients, Services, Env>

  apiRuntimeAliases.set(app, ctx)
  return ctx
}

/** 由 API 实例取配置刷新通道（组合层便利函数；层 1 用 `getConfigRefresh(runtime)`） */
export function getApiConfigRefresh(app: object): ConfigRefreshChannel {
  return getConfigRefresh(apiRuntimeAliases.get(app) ?? app)
}

/**
 * core 装配：`identity` + `roles` → `schema`（+ 路由契约守卫）→ `requestContext` →
 * `cookie` → `response` → `openapi` → `requestId` 回吐。
 *
 * 仅运行期入口执行——它装的是「请求怎么被处理」，构建期没有请求。
 */
export async function registerCoreStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, classifyStoreError?: ErrorClassifier): Promise<void> {
  await registerCore(ctx.app, {
    identity: ctx.server.app,
    roles: ctx.server.roles,
    env: ctx.env,
    classifyStoreError,
    readConfig: createConfigReader(ctx.configAccess),
  })
}

/**
 * **文档 core** 装配：`identity` + `roles` → `schema`（+ 路由契约守卫）→ `openapi`。
 *
 * 只装「把 zod schema 转成 OpenAPI 文档」所需的四件事。`requestContext` / `cookie` /
 * `response` / `requestId` 不装：它们影响的是请求怎么被处理，而构建期一条请求都不会发。
 * 守卫仍必须在——文档就是权限目录（§10-26）。角色声明同样挂到 `app` 上，保证两个入口
 * 挂载的是同一份 `defineServer` 产物。
 */
export async function registerDocumentCoreStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  await registerDocumentCore(ctx.app, { identity: ctx.server.app, roles: ctx.server.roles })
}

/** `runAssemble` 的开关（只有出文档路径会关掉标准插件） */
export interface AssembleOptions {
  /**
   * 是否安装标准插件预设（默认**是**）。
   *
   * 出文档路径必须关掉：那里没有 `services` / `config`（读即抛的占位），预设一装上去就会
   * 在注册期读配置 / 判断 auth 形状。文档只由路由声明决定，插件的请求期行为与它无关。
   */
  readonly standardPlugins?: boolean
}

/**
 * `assemble(ctx)`：把已建好的运行期产物交给应用，**之后就是普通 Fastify 代码**。
 *
 * 插件注册、路由声明、`onReady` 基线登记都在这一步发生；框架不做二次包装。
 *
 * 标准插件（`cors` / `auth` / `requestLimit`）在这里、业务 `assemble` 之前安装：业务不需要
 * 为它们写任何 `register`，但仍可在 `assemble` 里放路由 / 自定义插件。core 只认识
 * 「一次预设安装」这个动作，不认识具体插件（见 `plugins/preset.ts`）。
 */
export async function runAssemble<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, services: SlotView<Services>, clients: SlotView<Clients>, options: AssembleOptions = {}): Promise<void> {
  const serverContext = createServerContext({
    app: ctx.instance,
    log: ctx.log,
    services,
    clients,
    configAccess: ctx.configAccess,
    registerReadyTask: task => ctx.readyTasks.push(task),
  })

  // 标准插件以普通 Fastify 插件的形式注册，拿不到 `assemble` 的闭包 → 把 ctx 挂到根实例上
  attachServerContext(ctx.instance, serverContext)

  if (options.standardPlugins !== false) {
    await installStandardPlugins(ctx.instance, serverContext, ctx)
  }

  await ctx.server.assemble(serverContext)
}

/** 框架内置系统路由（`/` / `/health` / `/system/health` / `/system/openapi` / `/system/info`） */
export function registerSystemRoutesStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, services: SlotView<Services>): void {
  registerSystemRoutes(ctx.instance, {
    identity: ctx.server.app,
    services: services as Record<string, unknown>,
    readConfig: createConfigReader(ctx.configAccess),
  })
}

/**
 * 出文档路径传给 `assemble` 的 `services` / `clients` 占位。
 *
 * 文档只由路由声明决定，因此出 spec 既不构造、也不 `init` 业务单元；`config` 同样未产出
 * （`ConfigAccess.read()` 自己会抛）。
 *
 * ## 允许「取出来递给别人」，禁止「真的用它」
 *
 * 根视图的顶层读（`ctx.services.user`）是**允许**的：它返回一个**用法即抛**的代理。
 * 于是这两种写法在出 spec 时都正常：
 *
 * ```ts
 * const client = createInProcessAuthClient(ctx)      // 只是把 service 对象闭包起来
 * ctx.app.get('/user/:id', (req) => ctx.services.user.get(req.params.id))   // handler 请求期才读
 * ```
 *
 * 而 `ctx.services.user.get(…)`、`createUserRouter(ctx.services.user)`（工厂内部会读方法）
 * 这类**注册期真的用了**的写法会抛 `CONFIG_UNAVAILABLE`——不是安静地生成一份缺路由的 spec。
 *
 * 文档路径不会发出任何请求，因此这些代理永远不会在「合法时机」被读到。
 */
function unavailableView(label: string): Record<string, unknown> {
  const fail = (path: string): never => {
    throw new SystemError(
      'CONFIG_UNAVAILABLE',
      undefined,
      `generateOpenApi 路径不构造 \`${label}\`：装配期不得使用 ${path}（只允许捕获进 handler、请求期使用）`,
    )
  }

  const trap = (path: string): Record<string, unknown> =>
    new Proxy({} as Record<string, unknown>, {
      get: (_target, key) => fail(`${path}${String(key)}`),
      has: (_target, key) => fail(`${path}${String(key)}`),
      ownKeys: () => [],
    })

  return new Proxy({} as Record<string, unknown>, {
    get: (_target, key) => (typeof key === 'symbol' ? undefined : trap(`ctx.${label}.${String(key)}.`)),
    has: () => false,
    ownKeys: () => [],
  })
}

/** 系统路由（出文档路径：不构造 `services`） */
export function registerDocumentSystemRoutesStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>): void {
  registerSystemRoutesStep(ctx, unavailableView('services') as unknown as SlotView<Services>)
}

/**
 * 业务装配（出文档路径）：这是文档内容的**唯一**业务来源。
 *
 * `services` / `clients` 换成读即抛的占位；`config` 未产出时 `ctx.config` 本身读即抛。
 */
export async function runDocumentAssemble<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  await runAssemble(
    ctx,
    unavailableView('services') as unknown as SlotView<Services>,
    unavailableView('clients') as unknown as SlotView<Clients>,
    // 出文档路径没有 services / config：预设装上去会读占位（读即抛），且请求期行为与文档无关
    { standardPlugins: false },
  )
}

/** 把关闭流程挂到 `onClose`（谁 `close()` 谁负责释放） */
export function installShutdownHook<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, units: ShutdownUnits = {}): void {
  const flow = buildShutdownFlow(ctx, units)
  ctx.app.addHook('onClose', () => flow())
}
