import { attachSignalHandlers } from './api/signal.js'
import { initUnits, CLIENTS_STAGE, SERVICES_STAGE, STORES_STAGE } from './runtime/lifecycle.js'
import {
  createApiBootContext,
  createDocumentApiBootContext,
  installShutdownHook,
  registerCoreStep,
  registerDocumentCoreStep,
  registerDocumentSystemRoutesStep,
  registerSystemRoutesStep,
  runAssemble,
  runDocumentAssemble,
} from './api/steps.js'
import { buildClients, buildConfig, buildStores, buildServices, resolveAppEnv, runReadyTasks } from './runtime/steps.js'
import { loadEnvironment, resolveConfigEnv, CLEANABLE_ENVS } from './env.js'
import { SERVER_BRAND } from './types.js'
import { discoverTestDataModules, loadTestData } from './test-support/testdata.js'

import type { ConfigEnv } from './env.js'
import type { ShutdownUnits } from './runtime/steps.js'
import type { AppEnv, ServerDefinition, SlotGate } from './runtime/types.js'
import type { Assemble, AuthGate, OpenApiDocument, Server } from './types.js'
import type { TestDataContext } from './test-support/testdata.js'
import type { FastifyInstance } from 'fastify'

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
 * `defineServer(definition, assemble)`（N1 §1）——**纯定义**：产出一个 `Server` 对象，
 * 不建连、不起服务、不注册任何路由。
 *
 * 启动是另一个函数（`startServer`）的事——同一份定义可同时喂给「启动」与「出 spec」
 * （`generateOpenApi`）。
 *
 * ## 怎么用
 *
 * 一个服务**只在 `source/server.ts` 里写一次**，然后在三个地方消费它：
 *
 * ```ts
 * // source/server.ts
 * export const server = defineServer(
 *   // 内置插件（cors / auth / rateLimit）由框架默认安装；业务只需供给 `services.auth`
 *   { app, stores, config, clients, services },
 *   (ctx) => {
 *     ctx.app.get('/user/:id', (req) => ctx.services.user.get(req.params.id))
 *   },
 * )
 * ```
 * ```ts
 * await startServer(server)        // source/index.ts —— 启动
 * await generateOpenApi(server)    // build/openapi-gen.ts —— 出 spec
 * await createTestServer(server)   // *.test.ts —— 测试
 * ```
 *
 * ## 两个入参的分工
 *
 * - **第一个是「数据」**：身份块 + 四个槽位（`stores` / `config` / `clients` / `services`），
 *   框架据此按分层顺序把依赖建好、把生命周期跑完。
 * - **第二个是「代码」**：拿到 `ctx` 之后写的就是**普通 Fastify**——`addHook` / `register` /
 *   `get` / `post`，顺序由业务自己写。没有 `middlewares` / `routers` 槽位，也没有第二套注册 API。
 *   内置插件不在业务代码里注册：框架在业务 `assemble` 之前装好（见 `plugins/preset.ts`）。
 *
 * ## 两条容易踩的规矩
 *
 * - **本函数不读 env、不建连、不读库**。放在模块顶层是安全的：`import { server }` 不会有副作用。
 *   （需要 env 的工具进程自己调 `loadRuntimeEnvironment()`。）
 * - **`clients` 可省略**（省略 → 空客户端包）；`stores` / `config` / `services` 恒定。
 *   `assemble` 也是必填——没有业务代码就写 `() => {}`，保持「一份定义 = 数据 + 代码」的结构恒定。
 *
 * ## `roles`：唯一一个「可选但不是工厂」的槽位
 *
 * ```ts
 * defineServer({
 *   app: { service: 'account', version: '1.0.0' },
 *   roles: [{ key: 'account.basic', name: '基础用户权限', description: '…', global: true }],
 *   // …其余槽位
 * })
 * ```
 *
 * 它是**服务级角色声明**（角色元数据），与路由上的 `routerSchema({ permissions: ['account.basic'] })`
 * 一起构成权限目录：元数据声明一次、路由上只写 key 引用。缺省 = 不声明角色。
 * 「为什么元数据不能写在路由上」「为什么 key 不是 UUID」见 `PermissionRoleDefinition`。
 * 刻意不叫 `permissions`：路由上的 `permissions` 是「这条操作要哪些 role key」（引用），
 * 这里是「本服务有哪些角色」（定义）；同名会让定义与引用看起来是同一件事。
 * 与 `clients` 的可选不同：`clients` 是**工厂槽位**（省略即空客户端包），`roles` 是**声明**
 * （省略即没有角色声明），两者都不产生运行期依赖，都不需要写一行空实现。
 *
 * ## 扩展 env（`Env`）：`Env` 是**第一个**泛型，类型声明，不影响加载
 *
 * `Env` 排在泛型首位，就是为了能**单独手写**：`defineServer<{ FOO?: string }>({ ... }, assemble)` 把扩展字段
 * 的类型并进 `ctx.env`（`stores` / `config` 的 `ctx.env` 上可读、有类型）。不写即 `Env = object`
 * （无扩展，`ctx.env` 就是 `ConfigEnv`）。
 *
 * ⚠️ **TypeScript 限制（务必知道）**：只要**显式写了 `Env`**，其余四个泛型
 * （`Stores` / `Config` / `Clients` / `Services`）就**不再从工厂推导、一律退化为 `object`**
 * —— 这是 TS「类型参数全有或全无」的规则，不是本函数能绕过的。后果：`defineServer<MyEnv>({...})`
 * 产出的 `server` 上，`services` 等类型会塌成 `object`，`testServer.services.xxx` 之类会丢类型。
 *
 * 因此两种写法各有适用：
 * - **要完整推导**（典型业务服务，依赖 `ctx.services` / `ctx.config` 的类型）：**不写泛型**，
 *   把扩展 env 的类型写在**工厂参数标注**上——`stores: (ctx: StoresContext<{ FOO?: string }>) => ...`
 *   或 point-free 传入参数已标注的命名工厂。这样 `Env` 与其余泛型**一起被推导**，不丢类型。
 * - **只在意 `Env`、不依赖其余被推导类型**（简单服务 / 测试）：直接 `defineServer<MyEnv>({...}, assemble)`。
 *
 * ⚠️ **只声明类型，不参与加载**：env 的加载完全走框架内置逻辑（dotenv 分层 + 进程注入），框架
 * **不提供自定义加载**；运行期扩展字段的值就是内置加载后的 `process.env[key]`（字符串直通）。
 *
 * ```ts
 * // 写法一（推荐业务服务用）：不写泛型，Env 从工厂参数标注推导，其余泛型一起推导
 * function createStores(ctx: StoresContext<{ REDIS_KEY_PREFIX?: string }>) { ... }
 * export const server = defineServer({ app, stores: createStores, config, services }, assemble)
 *
 * // 写法二：显式手写 Env（首位）——简单；但其余泛型退化为 object
 * export const server = defineServer<{ REDIS_KEY_PREFIX?: string }>({ app, stores, config, services }, assemble)
 * ```
 */
export function defineServer<Env = object, Stores = object, Config = object, Clients = object, Services = object>(definition: ServerDefinition<Stores, Config, Clients, Services, Env> & SlotGate<Clients> & SlotGate<Services> & AuthGate<Services>, assemble: Assemble<NoInfer<Config>, NoInfer<Clients>, NoInfer<Services>>): Server<Stores, Config, Clients, Services, Env> {
  const server: Server<Stores, Config, Clients, Services, Env> = {
    ...definition,
    assemble: assemble as Assemble<Config, Clients, Services>,
    __brand: SERVER_BRAND,
  }
  return server
}

/**
 * `startServer()`——真正跑起来：建四层依赖、跑单元 `init`、交给 `assemble`、listen、装信号。
 *
 * 步序**就写在本函数里**，不抽到共享的「按模式分支」的装配器：
 * ```
 * env → stores → stores.init → core → config → clients → clients.init
 *     → services → services.init → systemRoutes → assemble
 *     → onClose → ready → readyTasks → testdata → listen/signal
 * ```
 *
 * - 最早阶段**固定加载 env**（`.env.dev < .env < .env.local`；`ENV=test` 追加 `.env.test.local`）。
 * - 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象。
 * - **一定 listen**：监听端口 + 装信号处理器是这个入口的定义，没有开关。不监听端口的是
 *   `createTestServer()`（`inject`），那是另一个入口——两个入口各自固定自己的行为，
 *   而不是同一个入口按环境变量 / 选项改行为。
 * - 硬性要求 `Server`（品牌）产物：传裸 `ServerDefinition` 是编译错误。
 *
 * ## `development` / `test` 下会自动装载 `testdata/`
 *
 * 真启动（本地 `pnpm dev`）在 `ready()` 之后、**listen 之前**装载 `<cwd>/testdata` 下的脚本并整体
 * `load()`（见 `test-support/testdata.ts`）：端口一旦对外，数据必须已经在位。脚本拿到的是装配好的
 * ctx（`env` + `stores` + `log`），所以它们写数据用的就是被测服务读数据的那份连接。
 * `ENV` 不在 `CLEANABLE_ENVS` 里（即生产）时**整段跳过**——这是 `startServer` 的唯一一处环境
 * 分支，且是安静的：生产不需要测试数据，也没有什么东西需要失败。
 *
 * `cleanup()` 在 `startServer` 路径上不会被调用：真启动要的就是「数据在」，不是「数据不在」。
 *
 * ## 怎么用
 *
 * ```ts
 * // source/index.ts —— 整个进程的启动点，只做这一件事
 * import { startServer } from '@taicode/common-server'
 * import { server } from './server'
 *
 * const app = await startServer(server)
 * ```
 *
 * 你**不需要**写：加载 `.env`、创建 Fastify、注册响应信封 / cookie / OpenAPI / 系统路由、
 * 装关闭钩子、装 `SIGTERM` / `SIGINT`。这些都由本函数固定完成，顺序写在下面的步序里。
 *
 * 你**需要**知道的两件事：
 * - 端口只读 env 的 `API_PORT`，**不回退 `PORT`**（`PORT` 属 nginx）。`API_PORT=0` 让内核
 *   分配空闲端口，多实例本地调试靠它。
 * - 失败时已构造的单元会被按固定顺序释放（关闭流程四步），不会漏掉连接池；错误原样抛给
 *   调用方——所以端口占用会让 `startServer` 直接 reject，需要在入口处接住。
 */
export async function startServer<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>): Promise<FastifyInstance> {
  const env = resolveAppEnv<Env>(loadEnvironment())

  const ctx = createApiBootContext(server, env)

  // 关闭钩子**在构造任何单元之前**挂上，并复用同一个可变 `units` 记录：
  // 装配中途失败（构造 / `init` / `ready` / 端口占用）时按「已经建好了哪些」释放。
  const units: ShutdownUnits = {}
  installShutdownHook(ctx, units)

  // 信号处理器「随 listen 装、随 close 卸」。但 Fastify 一旦 listening 就拒绝 `addHook`，
  // 所以 onClose 里的 detach 必须先挂上，处理器本身等 listen 成功后再装。
  let detachSignalHandlers = (): void => {}
  ctx.app.addHook('onClose', () => {
    detachSignalHandlers()
  })

  try {
    const storeBuild = await buildStores(ctx)
    units.stores = storeBuild.units
    await initUnits({ service: ctx.service, log: ctx.log, stage: STORES_STAGE, units: storeBuild.units })

    await registerCoreStep(ctx, storeBuild.classifyStoreError)
    await buildConfig(ctx, storeBuild.stores)

    const clientBuild = await buildClients(ctx, storeBuild.stores)
    units.clients = clientBuild.units
    await initUnits({ service: ctx.service, log: ctx.log, stage: CLIENTS_STAGE, units: clientBuild.units })

    const serviceBuild = await buildServices(ctx, storeBuild.stores, clientBuild.view)
    units.services = serviceBuild.units
    await initUnits({ service: ctx.service, log: ctx.log, stage: SERVICES_STAGE, units: serviceBuild.units })

    registerSystemRoutesStep(ctx, serviceBuild.view)
    await runAssemble(ctx, serviceBuild.view, clientBuild.view)

    await ctx.app.ready()

    // 启动期基线（如权限目录自注册）：必须晚于 `ready()`（swagger 就绪），且早于 testdata——
    // 它们写的是服务能正常判定的前提，不是样本数据。
    await runReadyTasks(ctx)

    // 服务已经完全就绪（路由 / 插件 / 关闭钩子都装好），现在把开发用样本数据写进去，然后才开门。
    // 顺序是**装配 → 数据 → listen**：端口一旦对外，第一条请求就必须能看到完整数据；反过来
    // （先 listen 再 load）会留下一段「端口在响应、数据还没就位」的窗口——本地前端 / 集成脚本
    // 恰好在这时请求，就是偶发的 404 / 空列表。
    //
    // 失败直接冒泡给调用方：`testdata/` 的脚本是服务能正常提供数据的前提，它失败时**不该**把端口
    // 占着等人发现。非可清理环境（生产）整段跳过——这是本入口唯一的环境分支。
    if (CLEANABLE_ENVS.includes(env.ENV)) {
      const testDataUnits = await discoverTestDataModules<Stores, Env, Config, Clients, Services>()
      if (testDataUnits.length > 0) {
        // testdata 跑在 `ready()` 之后：`config` / `clients` / `services` 都已就绪，一并注入。
        // `app` **不注入**（拿到它就能 `inject()`，等于用业务链路造数据，见 `TestDataContext`）。
        const testDataCtx: TestDataContext<Stores, Env, Config, Clients, Services> = {
          env,
          stores: storeBuild.stores,
          // 稳定 Proxy 活视图：装载脚本期间若恰好撞上一次自动刷新，读到的就是当前那份
          config: ctx.configAccess.view,
          clients: clientBuild.view,
          services: serviceBuild.view,
          log: ctx.log,
        }
        await loadTestData({ ctx: testDataCtx, units: testDataUnits, service: ctx.service })
      }
    }

    await ctx.app.listen({ port: resolvePort(env), host: DEFAULT_HOST })
  } catch (error) {
    // 装配 / 启动中途失败：把已构造的单元按固定四步释放掉（`units` 记录的就是「已经建好了哪些」），
    // 再把**原始错误**抛给调用方。释放本身再出错只记日志，不掩盖根因。
    try {
      await ctx.app.close()
    } catch (closeError) {
      ctx.log.error({ error: closeError, service: ctx.service }, '[server] 启动失败后的释放流程出错（原始错误照常抛出）')
    }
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
 *   → 5 条系统路由
 *   → assemble（services / clients / config 为「读即抛」占位）
 *   → ready → swagger() → close()
 * ```
 *
 * **不构造 `stores` / `config` / `clients` / `services`**：它们存在的意义是「让服务跑起来」
 * （连接池、配置、外部客户端、业务单元及其 `init()`），而构建期不跑服务。
 *
 * **文档来源仍是 `assemble` + 系统路由**：`assemble` 照常执行（路由声明就在里面），但它拿到的
 * `ctx.services` / `ctx.clients` 是**读即抛**的占位，`ctx.config` 也未产出（读即抛）。
 * 于是契约变成一条运行期护栏：**装配期不得解引用这些值**——只能把它们捕获进 handler、在
 * 请求期使用。`ctx.app.get('/x', (req) => ctx.services.user.get(...))` 没问题；
 * `createUserRouter(ctx.services.user)` 会在这里直接抛 `CONFIG_UNAVAILABLE`。
 *
 * **红线**：全程**不得要求配置有效** —— 不跑 `stores` / `config` / `clients` / `services` 槽位、
 * 不要求 `DATABASE_URL` / `REDIS_URL` 有效。
 *
 * **没有关闭流程**：`init()` 与建连都没发生，无物可释放；`close()` 只为释放 Fastify 自身句柄。
 *
 * ## 怎么用
 *
 * ```ts
 * // build/openapi-gen.ts
 * import { writeFile } from 'node:fs/promises'
 * import { generateOpenApi } from '@taicode/common-server'
 * import { server } from '../source/server'
 *
 * const document = await generateOpenApi(server)
 * await writeFile('openapi.json', JSON.stringify(document, null, 2))
 * ```
 *
 * 这一段在**构建期**跑，因此必须能离线成功：不需要数据库、不需要 Redis、不需要任何 env。
 * 如果你的装配代码在注册期"真的用了" `services.xxx`（而不是只把它捕获进 handler），这条路会抛
 * `CONFIG_UNAVAILABLE`——那不是 bug，是在提醒「注册期不该依赖运行期产物」。
 */
export async function generateOpenApi<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>): Promise<OpenApiDocument> {
  // 不加载 .env 文件、不读配置、不跑 `stores` / `config` 槽位（出 spec 不要求 env 有效，也不构造 stores / config）
  const env = resolveConfigEnv() as AppEnv<Env>

  const ctx = createDocumentApiBootContext(server, env)

  try {
    await registerDocumentCoreStep(ctx)
    registerDocumentSystemRoutesStep(ctx)
    await runDocumentAssemble(ctx)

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
