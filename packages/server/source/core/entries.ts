import { initServiceUnits } from './boot/lifecycle.js'
import { attachSignalHandlers } from './boot/signal.js'
import {
  buildClients,
  buildConfig,
  buildResources,
  buildServices,
  createBootContext,
  createDocumentContext,
  installShutdownHook,
  registerCoreStep,
  registerDocumentCoreStep,
  registerDocumentRoutersStep,
  registerDocumentSystemRoutesStep,
  registerMiddlewares,
  registerRouters,
  registerSystemRoutesStep,
} from './boot/steps.js'
import { loadEnvironment, resolveConfigEnv } from './env.js'
import { SERVER_BRAND } from './types.js'

import type { ConfigEnv } from './env.js'
import type { OpenApiDocument, Server, ServerConfig } from './types.js'
import type { FastifyInstance } from 'fastify'

export { SERVER_BRAND } from './types.js'

/** 默认监听地址 */
const DEFAULT_HOST = '0.0.0.0'

function resolvePort(env: ConfigEnv): number {
  const parsed = Number(env.API_PORT)
  // `0` 是合法值：交给内核分配空闲端口（测试与多实例本地调试都靠它，而不是靠「不监听」开关）
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`[server] API_PORT is required to listen (got "${env.API_PORT}")`)
  }
  return parsed
}

/**
 * `defineServer()`（N1 §1）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 启动是另一个函数（`startServer`）的事——同一份定义可同时喂给「启动」与「出 spec」
 * （`generateOpenApi`）。调用方**不写泛型**：`R` / `C` / `CL` / `S` 全部从工厂返回类型推导。
 */
export function defineServer<R, C, CL, S>(config: ServerConfig<R, C, CL, S>): Server<R, C, CL, S> {
  const server: Server<R, C, CL, S> = {
    ...config,
    __brand: SERVER_BRAND,
  }
  return server
}

/** 供内部/调试使用：判断是否为 `defineServer()` 产物 */
export function isServer(value: unknown): value is Server<unknown, unknown, unknown, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { __brand?: unknown }).__brand === SERVER_BRAND
  )
}

/**
 * `startServer()`——真正跑起来：构造资源、加载配置、建客户端、建服务、装中间件、注册路由、listen、装信号。
 *
 * 步序**就写在本函数里**，不抽到共享的「按模式分支」的装配器：
 * ```
 * env → resources → core → config → clients → services → services.init() → middlewares
 *     → systemRoutes → routers → onClose → ready → listen/signal
 * ```
 *
 * - 最早阶段**固定加载 env**（`.env.dev < .env < .env.local`；`ENV=test` 追加 `.env.test.local`）。
 * - 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象。
 * - **一定 listen**：监听端口 + 装信号处理器是这个入口的定义，没有开关。不监听端口的是
 *   `createTestServer()`（`inject`），那是另一个入口——两个入口各自固定自己的行为，
 *   而不是同一个入口按环境变量 / 选项改行为。
 * - 硬性要求 `Server`（品牌）产物：传裸 `ServerConfig` 是编译错误。
 */
export async function startServer<R, C, CL, S>(server: Server<R, C, CL, S>): Promise<FastifyInstance> {
  const env = loadEnvironment()

  const ctx = createBootContext(server, env)

  const { resources, classifyResourceError } = await buildResources(ctx)
  await registerCoreStep(ctx, classifyResourceError)
  await buildConfig(ctx, resources)
  const clients = await buildClients(ctx, resources)
  const services = await buildServices(ctx, resources, clients)
  await initServiceUnits({ service: ctx.service, log: ctx.log, services: services as Record<string, unknown> })
  await registerMiddlewares(ctx, services, clients)
  registerSystemRoutesStep(ctx, services)
  await registerRouters(ctx, services, clients)

  installShutdownHook(ctx, services)

  // 信号处理器「随 listen 装、随 close 卸」。但 Fastify 一旦 listening 就拒绝 `addHook`，
  // 所以 onClose 里的 detach 必须先挂上，处理器本身等 listen 成功后再装。
  let detachSignalHandlers = (): void => {}
  ctx.app.addHook('onClose', () => {
    detachSignalHandlers()
  })

  await ctx.app.ready()

  try {
    await ctx.app.listen({ port: resolvePort(env), host: DEFAULT_HOST })
  } catch (error) {
    // 端口占用 / 地址不可用：把已构造的资源按固定七步释放掉，再把错误抛给调用方
    await ctx.app.close()
    throw error
  }

  detachSignalHandlers = attachSignalHandlers(ctx.app, ctx.log)

  return ctx.app
}

/**
 * `generateOpenApi()`——只出 spec。
 *
 * **文档只由「路由声明 + zod → JSON Schema 变换」决定**，因此这里只跑那两件事：
 * ```
 * 最小 Fastify（无 logger / 无 requestId）
 *   → schema 契约（zod compiler + 路由守卫）+ swagger
 *   → 5 条系统路由 → routers
 *   → ready → swagger() → close()
 * ```
 *
 * **不构造 `resources` / `config` / `clients` / `services`**：它们存在的意义是「让服务跑起来」
 * （连接池、配置、外部客户端、业务单元及其 `init()`），而构建期不跑服务。
 *
 * **文档来源只有两处**：`routers` 与系统路由。其他槽位结构上就拿不到 `app`
 * （`resources` / `config` / `clients` / `services` 的 ctx 里**没有 `app`**），因此根本无法
 * 注册路由；于是也不需要执行它们去「发现」什么——那本来就不可能发现出接口。
 *
 * 代价是一条必须遵守的契约：`routers` / 系统路由在**注册期不得读取 `services` / `clients`**
 * （只能捕获进 handler、请求期使用）。这与既有规则 B 同属一类——构造期本来就不允许
 * 查库 / 建连 / 发请求。
 *
 * **红线**：全程**不得要求配置有效** —— 不跑 `config` / `clients` 槽位、不要求 `DATABASE_URL` /
 * `REDIS_URL` 有效；`ctx.config` / `ctx.clients` 读到即抛 `CONFIG_UNAVAILABLE`。
 *
 * **没有关闭流程**：`init()` 与建连都没发生，无物可 flush；`close()` 只为释放 Fastify
 * 自身句柄。
 */
export async function generateOpenApi<R, C, CL, S>(server: Server<R, C, CL, S>): Promise<OpenApiDocument> {
  // 不加载 .env 文件、不读配置
  const env = resolveConfigEnv()

  const ctx = createDocumentContext(server, env)

  try {
    await registerDocumentCoreStep(ctx)
    registerDocumentSystemRoutesStep(ctx)
    await registerDocumentRoutersStep(ctx)

    await ctx.app.ready()

    const swagger = (ctx.app as FastifyInstance & { swagger?: () => OpenApiDocument }).swagger
    if (typeof swagger !== 'function') {
      throw new Error('[generateOpenApi] @fastify/swagger is not registered')
    }

    return swagger.call(ctx.app) as unknown as OpenApiDocument
  } finally {
    await ctx.app.close()
  }
}
