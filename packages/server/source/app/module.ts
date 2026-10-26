import type { SystemError } from '@taicode/common-base'
import type { FastifyPluginAsync } from 'fastify'

import type { ConfigModule, ServerHooks, ShutdownImplementations, StepImplementations } from './types.js'

/**
 * 封闭模块名集合（design §3.1 十项）。
 *
 * 数组顺序即「注册顺序」，也是装配期报错文案里 `Allowed: ...` 的顺序，**不得重排**。
 */
export const MODULE_NAMES = [
  'env',
  'database',
  'redis',
  'context',
  'response',
  'cors',
  'schema',
  'rate-limit',
  'auth',
  'openapi',
] as const

export type ModuleName = (typeof MODULE_NAMES)[number]

/**
 * P1 尚未提供默认实现的模块 → 各自的落地阶段（design §3.1 十项里除 `env` / `database` / `redis`
 * 之外的七个）。阶段号取自 `proposals/P1-boot-shutdown.md`：`openapi` 在 P2、`auth` 在 P4、其余在 P3。
 *
 * P1 过渡规则（design §3.2 + 提案 §3.3）：这些名字**必须由调用方显式写 `false`**（或直接提供
 * 一个同名的整体覆盖实现），否则装配期按**真实阶段号**报错 —— 静默 no-op 会让调用方少注册插件
 * 却启动成功。
 */
export const PENDING_MODULES = {
  context: 'P3',
  response: 'P3',
  cors: 'P3',
  schema: 'P3',
  'rate-limit': 'P3',
  auth: 'P4',
  openapi: 'P2',
} as const

export type PendingModuleName = keyof typeof PENDING_MODULES

export type PendingModuleStage = (typeof PENDING_MODULES)[PendingModuleName]

/** 模块契约：可贡献「初始化步骤实现 / Fastify 插件 / 生命周期 hook / 关闭逻辑」四类东西（design §3.1） */
export interface ServerModule {
  /** 具名单元；装配期校验「键 == name」「不重复」「在封闭集合内」 */
  name: ModuleName
  /** ① 初始化步骤实现：key 只能是 §4.1 的既定槽位，不得新增 / 重排步骤 */
  steps?: Partial<StepImplementations>
  /** ② Fastify 插件：注册进第 7 步 `registerCorePlugins` */
  plugins?: FastifyPluginAsync[]
  /** ③ 生命周期 hook（见 design §4.2）；模块提供的 hook 不再是顶层选项 */
  hooks?: ServerHooks
  /** ④ 关闭逻辑：只能命中 §5 的 7 个既定槽位 */
  shutdown?: Partial<ShutdownImplementations>
  /** 依赖的其它模块名；装配期做拓扑校验（指向被跳过的模块即报错） */
  dependsOn?: ModuleName[]
}

/** 模块装配入参（design §3.2）：未出现 = 默认实现；`false` = 跳过；对象 = 整体覆盖 */
export interface ModuleAssembly<Db = unknown> {
  env?: false | ServerModule
  database?: false | DatabaseModule<Db>
  redis?: false | ServerModule
  context?: false | ServerModule
  response?: false | ServerModule
  cors?: false | ServerModule
  schema?: false | ServerModule
  'rate-limit'?: false | ServerModule
  auth?: false | ServerModule
  openapi?: false | ServerModule
}

/** `database` 模块步骤 3 的入参（design §3.3） */
export interface DatabaseClientParams {
  config: ConfigModule
  postgresConfig: unknown
}

/** 各仓生成的 Prisma 命名空间里、错误分类用到的 5 个错误类构造器（跨包 instanceof 不可靠，决策 #9） */
export interface PrismaErrorConstructors {
  PrismaClientKnownRequestError: new (...args: never[]) => unknown
  PrismaClientUnknownRequestError: new (...args: never[]) => unknown
  PrismaClientValidationError: new (...args: never[]) => unknown
  PrismaClientInitializationError: new (...args: never[]) => unknown
  PrismaClientRustPanicError: new (...args: never[]) => unknown
}

export type PrismaOperationKey = 'known' | 'unknown' | 'validation' | 'initialization' | 'rustPanic'

/** 可选覆盖的 operation 标签（默认对齐 design §2.3 的统一口径） */
export type PrismaOperationLabels = Partial<Record<PrismaOperationKey, string>>

/**
 * 数据层端口（design §3.3）：任何实现只要满足它即可整体替换。
 *
 * 契约相同（同名、同贡献面）即可换实现——「支持非 Prisma 数据库」靠模块替换达成。
 */
export interface DatabaseModule<Db = unknown> extends ServerModule {
  name: 'database'
  /** 步骤 3：建立连接。默认 Prisma 实现 = `new PrismaClient(...)` */
  createClient(params: DatabaseClientParams): Db | Promise<Db>
  /** 错误分类：命中 → `SystemError('DATABASE_ERROR', …)`；未命中 → `null`（落回 UNKNOWN_ERROR 兜底） */
  classifyError(error: unknown): SystemError | null
  /** §5-7：释放连接。默认 = `db.$disconnect()` */
  dispose?(db: Db): Promise<void>
}
