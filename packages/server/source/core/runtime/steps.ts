import { Disposer } from '@taicode/common-base'
import { createBootScope, defineModule, defineStage } from '@taicode/common-base/boot'

import {
  createClientsContext,
  createConfigAccess,
  createConfigContext,
  createConfigRefreshChannel,
  createServiceContext,
  createStoresContext,
  provideConfig,
  readConfigKey,
  registerConfigRefresh,
  splitUnits,
} from './context.js'
import { cleanUnits, CLIENTS_STAGE, CONFIG_STAGE, disposeUnits, initUnits, SERVICES_STAGE, STORES_STAGE } from './lifecycle.js'

import type { BootDefinition, BootScope } from '@taicode/common-base/boot'
import type { ConfigAccess, ConfigRefreshChannel } from './context.js'

import type { UnitEntry } from './lifecycle.js'
import type { ConfigEnv } from '../env.js'
import type { AppEnv, ErrorClassifier, LoggerLike, RuntimeDefinition, SlotView } from './types.js'

/**
 * **服务运行时装配步料**（layer 1）。
 *
 * `env → stores → config → clients → services` 这一段只依赖这些步骤；它们**不认识 Fastify /
 * `app` / HTTP**，也不 import API 层。API 层的装配步骤见 `core/api/steps.ts`。
 *
 * 四个槽位在这里被映射成同一个 `BootDefinition`：每个槽位是 `base/boot` 的一个 stage，
 * 生命周期与阶段顺序由内核执行；槽位内部仍用 `initUnits` / `cleanUnits` / `disposeUnits`
 * 保留逐单元日志与「对象声明序」语义。
 */

/** 槽位在内核里的 token（Symbol：不与 stores / services 的键冲突） */
export const STORES_SLOT = Symbol.for('taicode.runtime/stores')
export const CONFIG_SLOT = Symbol.for('taicode.runtime/config')
export const CLIENTS_SLOT = Symbol.for('taicode.runtime/clients')
export const SERVICES_SLOT = Symbol.for('taicode.runtime/services')

/** 一次运行时装配的四个槽位产物 */
export interface RuntimeSlotBuilds<Stores, Config, Clients, Services> {
  readonly stores: StoreBuildResult<Stores>
  readonly config: Awaited<Config>
  readonly clients: SlotBuildResult<Clients>
  readonly services: SlotBuildResult<Services>
}

/**
 * 结算 `ctx.env`：**完全按内置逻辑加载**（dotenv 分层 + 进程注入已由 `loadEnvironment` /
 * `prepareTestDatabase` 做完，结果在 `base` 与 `process.env` 里），这里只把两者合成最终视图。
 *
 * - `base`：框架固定约定值（`ENV` / `API_PORT` / `DATABASE_URL` / ...，已归一化）；
 * - 应用声明的扩展字段（`Env`，`defineServer` 的第一个泛型）：运行期取**内置加载后的**
 *   `process.env[key]` 字符串直通——框架**不提供自定义加载**，也不对扩展字段做映射 / 校验 / 默认值。
 *
 * 返回「`process.env` 直通 + 固定约定覆盖」：固定键以归一化后的 `base` 为准（放最后覆盖），
 * 其余键保持内置加载后的原始字符串。类型上窄化为 `AppEnv<Env>`（只暴露固定键 + 声明的扩展键）。
 *
 * `Env` 由调用方（`startServer` / `createTestServer`）显式传入其自身的 `Env` 泛型。
 */
export function resolveAppEnv<Env>(base: ConfigEnv): AppEnv<Env> {
  const passthrough: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      passthrough[key] = value
    }
  }
  return { ...passthrough, ...base } as AppEnv<Env>
}

/**
 * **服务运行时上下文**：`env → stores → config → clients → services` 这一段只依赖这些字段。
 *
 * 没有 `app` / `instance`——HTTP（以及任何其它传输）只是消费运行时产物的一种方式，
 * 运行时本身不假设自己会被怎样暴露。
 */
export interface RuntimeBootContext<Stores, Config, Clients, Services, Env> {
  server: RuntimeDefinition<Stores, Config, Clients, Services, Env>
  env: AppEnv<Env>
  log: LoggerLike
  /** 四个槽位组成的运行时作用域（生命周期 / 阶段顺序由 `base/boot` 执行） */
  scope: BootScope
  /** 身份块的 `service`（日志标签用） */
  service: string
  /** `config` 槽位的**读取能力**（出 spec 路径未产出 → `read()` 抛错） */
  configAccess: ConfigAccess<Config>
  /** `config` 的**刷新通道**（config 模块接上实现；出 spec 路径恒未接上） */
  configRefresh: ConfigRefreshChannel
  /**
   * 启动期基线任务（由 API 层的 `assemble` 经 `ctx.onReady` 登记）。
   *
   * 生产在 ready 后执行一次；`TestServer.reset()` 在单元 `clean()` 之后**重放**——
   * 这些任务写的是「清库会连根拔掉的基线」，不重放等于复位后少了启动副作用。
   * 因此登记的任务必须**幂等**（重建基线，而不是累加状态）。
   */
  readyTasks: Array<() => Promise<void>>
  /**
   * 框架**内部**释放器：只放不属于任何槽位的后台资源（当前只有 `config` 自动刷新定时器）。
   *
   * 业务常驻资源必须在槽位里**作为单元返回**——`ctx` 上不提供释放入口。
   */
  background: Disposer
}

/**
 * 建**运行时**上下文：只依赖定义 + env + log，不创建任何传输层对象。
 *
 * `log` 由调用方注入（组合层用 API 实例的 `app.log`；非 HTTP 进程传自己的 logger）。
 * 层 1 因此不需要知道 pino / Fastify 的存在。
 */
export function createRuntimeBootContext<Stores, Config, Clients, Services, Env>(definition: RuntimeDefinition<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>, log: LoggerLike): RuntimeBootContext<Stores, Config, Clients, Services, Env> {
  const ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env> = {
    server: definition,
    env,
    log,
    // 占位：scope 的定义要在 ctx 建好之后才能引用它（stage 工厂闭包会读 ctx.scope）
    scope: undefined as unknown as BootScope,
    service: definition.app.service,
    configAccess: createConfigAccess<Config>(),
    configRefresh: createConfigRefreshChannel(),
    readyTasks: [],
    background: new Disposer({ log, label: 'background' }),
  }

  ctx.scope = createBootScope(buildRuntimeDefinition(ctx), { log, service: ctx.service })

  // 通道按 runtime 登记（旁表，不装饰任何对外对象）：`TestServer.reset()` 据此重跑配置加载
  registerConfigRefresh(ctx, ctx.configRefresh)
  return ctx
}

/**
 * 取**已加载**配置的访问器（框架内置单元消费配置的唯一入口）。
 *
 * 出 spec 路径下 `config` 槽位未产出，读到即抛 `CONFIG_UNAVAILABLE`——
 * 「构造期不得读配置」因此有运行期护栏，而不只是文档约定。
 */
export function createConfigReader<Config>(configAccess: ConfigAccess<Config>): (key: string) => unknown {
  return (key: string): unknown => readConfigKey(configAccess.read(), key)
}

/**
 * 把各存储在 `defineStore(value, { classifyError })` 上声明的分类器合成单个分类器。
 *
 * 范式：**一个存储一个分类器，各管各的错误域**（认领不了就返回 `null` 交给下一个）。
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

export interface StoreBuildResult<Stores> {
  /** 剔除了「编译期静态关闭」（值为 `false`）的键，并完成单元解包 */
  stores: SlotView<Stores>
  /** 待执行的单元（按声明序；空数组 = 无生命周期） */
  units: UnitEntry[]
  /** 各存储声明的分类器合成结果（零个 = `undefined`） */
  classifyStoreError: ErrorClassifier | undefined
}

/**
 * `stores(ctx)`：**只构造、不建连**（仅运行期入口执行）。
 *
 * 只看两件事：调用工厂、拆解单元（视图 + 待执行的 `init` / `clean` / `dispose`）。**不执行**
 * `init` —— 那是入口显式写明的下一步，与整个 `steps.ts` 【步料不是流程】的定位一致。
 */
export async function buildStores<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): Promise<StoreBuildResult<Stores>> {
  const built = (await ctx.server.stores(createStoresContext({ env: ctx.env, log: ctx.log }))) as Stores

  const { view, units, classifiers } = splitUnits(built as object)

  return {
    stores: view as SlotView<Stores>,
    units,
    classifyStoreError: combineClassifiers(classifiers),
  }
}

/** `config` 自动更新的默认间隔（毫秒）。用「分钟级节拍 + 原子替换」，不是缓存 TTL 语义。 */
export const DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000

/**
 * 当前生效的节拍（默认 `DEFAULT_CONFIG_REFRESH_INTERVAL_MS`）。
 *
 * **不是对外配置面**：`defineServer` 不提供 `configRefresh` 之类的开关，节拍由框架内部持有
 * （`app` 桶也不导出本模块）。这里留一个可调入口只服务于测试——否则验证一次自动重跑要真等 60s。
 * 传 `0` 即关闭自动节拍（只剩 `TestServer.reset()` 内部那一次重跑），测试「只手动刷新」的语义时用。
 */
let configRefreshIntervalMs = DEFAULT_CONFIG_REFRESH_INTERVAL_MS

/** 仅供测试：调整自动重跑节拍；返回恢复默认值的函数。**不属于对外 API** */
export function setConfigRefreshIntervalForTesting(intervalMs: number): () => void {
  const previous = configRefreshIntervalMs
  configRefreshIntervalMs = intervalMs
  return () => {
    configRefreshIntervalMs = previous
  }
}

/**
 * `config(ctx)`：**仅运行期**（出 spec 路径不跑）。
 *
 * 工厂先跑一次拿到首份配置，之后由框架按内部节拍（默认 60s）**自动重跑**；测试复位时
 * 由 `TestServer.reset()` 内部再触发一次（业务侧没有手动刷新入口）。每次成功的重跑都原子替换 `ConfigAccess` 里的值，
 * 因此所有 `ctx.config` 消费点（稳定 Proxy 活视图）都读到最新一份。
 *
 * **失败语义 fail-open**：重跑抛错时保留上一份配置、只 `log.error`——配置源短暂不可用
 * （库在切换、网络抖动）不应该让整个进程退化成「没有配置」。启动期首次加载失败仍然**抛**：
 * 那时没有任何「上一份」可留，带着半份配置开门更糟。
 *
 * 定时器归 `ctx.background` 所有，关闭时（第一步 `flushBackground`）被清掉；并 `unref()`，
 * 单独跑脚本时不会因为它在跑而吊住事件循环。
 */
/** 调一次 `config` 工厂并原子替换；返回本次产物（config 模块的值） */
async function loadConfig<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>): Promise<Awaited<Config>> {
  const config = (await ctx.server.config(createConfigContext({ env: ctx.env, log: ctx.log, stores }))) as Awaited<Config>

  // 引用级整体替换：读到的永远是「上一次成功的完整值」，不存在读到半份的窗口
  provideConfig(ctx.configAccess, config)
  return config
}

/** 把刷新通道接到「重跑 config 工厂」上（只由 config 模块的 create 调用一次） */
function attachConfigRefresh<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>): void {
  ctx.configRefresh.attach(async (): Promise<void> => {
    try {
      await loadConfig(ctx, stores)
      ctx.log.debug({ service: ctx.service, stage: CONFIG_STAGE }, '[config] refreshed')
    } catch (error) {
      // fail-open：保留上一份配置。手动刷新需要**知道**失败，所以这里抛，由调用方决定怎么报
      ctx.log.error({ service: ctx.service, stage: CONFIG_STAGE, error }, '[config] refresh failed: keep previous value')
      throw error
    }
  })
}

/** 启动自动节拍（config 模块的 init）；定时器归 `ctx.background`，关闭时先被 flush */
function startConfigRefreshTimer<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): void {
  const intervalMs = configRefreshIntervalMs
  if (intervalMs <= 0) {
    return
  }

  const timer = setInterval(() => {
    // 定时触发的失败已经在 attach 的实现里 `log.error` 过了，这里只需吞掉 rejection
    // （单飞保证重叠节拍复用同一次重跑，不会堆积）
    void ctx.configRefresh.refresh().catch(() => undefined)
  }, intervalMs)

  timer.unref()
  ctx.background.add(() => {
    clearInterval(timer)
  })
}

/** `clients(ctx)` / `services(ctx)` 的构造结果：对外视图 + 待执行单元 */
export interface SlotBuildResult<Value> {
  /** 剔除了「编译期静态关闭」（值为 `false`）的键，并完成单元解包 */
  view: SlotView<Value>
  /** 待执行的单元（按声明序；空数组 = 无生命周期） */
  units: UnitEntry[]
}

/**
 * `clients(ctx)`：**仅运行期**（需要 `config`，出 spec 路径不跑）。
 *
 * 外部客户端的地址 / 凭证来自业务配置，所以它必须排在 `config` 之后；
 * 又因为多个 service 要共享同一份实例（`services` 之间允许依赖，但不推荐把它当作共享通道），
 * 所以它必须排在 `services` 之前。
 *
 * **槽位可选**：应用省略 `clients` 时，这里按「空客户端包」处理（`Clients` 退化为空）。
 */
export async function buildClients<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>): Promise<SlotBuildResult<Clients>> {
  if (ctx.server.clients === undefined) {
    return { view: {} as SlotView<Clients>, units: [] }
  }

  const built = (await ctx.server.clients(
    createClientsContext({ log: ctx.log, stores, configAccess: ctx.configAccess }),
  )) as Clients

  // `clients` 多是第三方对象：只认 `defineClient` 的品牌外壳，不猜裸对象的方法名
  const { view, units } = splitUnits(built as object)

  return { view: view as SlotView<Clients>, units }
}

/**
 * `services(ctx)`：**只构造**（`init` 由入口显式执行）。
 *
 * 与 `stores` / `clients` 不同，服务是自家对象，**裸对象上的 `init` / `clean` / `dispose`**
 * 也会被识别为生命周期（`detectBare`）。
 */
export async function buildServices<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>, clients: SlotView<Clients>): Promise<SlotBuildResult<Services>> {
  const built = (await ctx.server.services(
    createServiceContext({ log: ctx.log, stores, configAccess: ctx.configAccess, clients }),
  )) as Services

  const { view, units } = splitUnits(built as object, { detectBare: true })

  return { view: view as SlotView<Services>, units }
}

/**
 * 把四个槽位映射成一个 `BootDefinition`：
 *
 * ```
 * stores → config → clients → services
 * ```
 *
 * 每个槽位是一个 module：`create` 调对应工厂并保留产物；生命周期方法把该槽位的
 * `initUnits` / `cleanUnits` / `disposeUnits` 接上（槽位内部的逐单元顺序与日志保持不变）。
 * 阶段顺序、逆序释放、作用域由 `base/boot` 统一执行。
 */
function buildRuntimeDefinition<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): BootDefinition {
  let storesBuild: StoreBuildResult<Stores> | undefined
  let clientsBuild: SlotBuildResult<Clients> | undefined
  let servicesBuild: SlotBuildResult<Services> | undefined

  const unitsLifecycle = (stage: string, getUnits: () => readonly UnitEntry[] | undefined) => ({
    init: async () => initUnits({ service: ctx.service, log: ctx.log, stage, units: getUnits() }),
    clean: async () => cleanUnits({ service: ctx.service, log: ctx.log, stage, units: getUnits() }),
    dispose: async () => disposeUnits({ service: ctx.service, log: ctx.log, stage, units: getUnits() }),
  })

  return {
    stages: [
      defineStage(STORES_STAGE, [
        defineModule(
          STORES_SLOT,
          async () => {
            storesBuild = await buildStores(ctx)
            return storesBuild
          },
          unitsLifecycle(STORES_STAGE, () => storesBuild?.units),
        ),
      ]),
      defineStage(CONFIG_STAGE, [
        defineModule(
          CONFIG_SLOT,
          async () => {
            const stores = ctx.scope.get<StoreBuildResult<Stores>>(STORES_SLOT).stores
            const config = await loadConfig(ctx, stores)
            attachConfigRefresh(ctx, stores)
            return config
          },
          {
            init: () => startConfigRefreshTimer(ctx),
            // 装配失败回滚时也要停掉刷新定时器；正常关闭时 `flushBackground` 已先执行
            dispose: () => ctx.background.dispose(),
          },
        ),
      ]),
      defineStage(CLIENTS_STAGE, [
        defineModule(
          CLIENTS_SLOT,
          async () => {
            const stores = ctx.scope.get<StoreBuildResult<Stores>>(STORES_SLOT).stores
            clientsBuild = await buildClients(ctx, stores)
            return clientsBuild
          },
          unitsLifecycle(CLIENTS_STAGE, () => clientsBuild?.units),
        ),
      ]),
      defineStage(SERVICES_STAGE, [
        defineModule(
          SERVICES_SLOT,
          async () => {
            const stores = ctx.scope.get<StoreBuildResult<Stores>>(STORES_SLOT).stores
            const clients = ctx.scope.get<SlotBuildResult<Clients>>(CLIENTS_SLOT).view
            servicesBuild = await buildServices(ctx, stores, clients)
            return servicesBuild
          },
          unitsLifecycle(SERVICES_STAGE, () => servicesBuild?.units),
        ),
      ]),
    ],
  }
}

/** 初始化四个槽位（阶段顺序由 `base/boot` 保证），返回各自产物 */
export async function initRuntimeSlots<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): Promise<RuntimeSlotBuilds<Stores, Config, Clients, Services>> {
  await ctx.scope.init()
  return {
    stores: ctx.scope.get<StoreBuildResult<Stores>>(STORES_SLOT),
    config: ctx.scope.get<Awaited<Config>>(CONFIG_SLOT),
    clients: ctx.scope.get<SlotBuildResult<Clients>>(CLIENTS_SLOT),
    services: ctx.scope.get<SlotBuildResult<Services>>(SERVICES_SLOT),
  }
}

/** 测试复位：按阶段 / 声明序执行槽位的 `clean()` */
export async function cleanRuntimeSlots<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  await ctx.scope.clean()
}

/**
 * 执行 `assemble` 登记的启动期基线任务（`ctx.onReady`），**按登记序、逐个 await**。
 *
 * 必须在 `app.ready()` 之后调用：任务可能要读 `app.swagger()`（权限目录的来源），
 * 而 swagger 自身也挂在 `onReady` 上。生产入口只跑一次；`TestServer.reset()` 会重放。
 *
 * 失败**冒泡**：基线没建起来就继续，等于后面所有请求都在半成品世界里判定。
 */
export async function runReadyTasks<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  for (const task of ctx.readyTasks) {
    await task()
  }
}

/** 一次装配拆出的三阶段单元（关闭顺序：services → clients → stores，各阶段逆序） */
/**
 * 关闭流程：先 flush 框架后台资源（config 定时器），再让作用域按逆序释放槽位。
 *
 * 由 `onClose` 钩子触发；spec 入口在 `finally` 里 `close()` 同样会走它——
 * 「构造了什么就释放什么」，构建脚本不再留下未释放的存储。
 */
export function buildShutdownFlow<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): () => Promise<void> {
  return async (): Promise<void> => {
    try {
      await ctx.background.dispose()
    } catch (error) {
      ctx.log.error({ error, step: 'flushBackground', service: ctx.service }, '[shutdown] step failed')
    }
    await ctx.scope.dispose()
  }
}
