import { SystemError } from './errors.js'

import type { DatabaseClientParams, DatabaseErrorClass, DatabaseModule } from './types.js'

/**
 * 数据层单元 `database` 的默认实现：Prisma（设计 §3.1 ③ / §3.2 / 调研 D）。
 *
 * - 连接串 `DATABASE_URL` 由**框架在配置前**直接读 env（固定约定，D9）；本实现只做解析 + 构造，
 *   **不建连**（Prisma 懒连接，规则 A）。
 * - 生成的 client（各仓 `@prisma/generated/*`）**不可从 common 引用**，必须由各仓经参数注入；
 *   错误分类用**各仓自己那份**命名空间（跨包 `instanceof` 不可靠）。
 */

/** `DATABASE_URL` 缺省 schema */
export const DEFAULT_DATABASE_SCHEMA = 'public'

/** 数据库错误的统一错误码 */
export const DATABASE_ERROR_STATUS = 'DATABASE_ERROR'

/** 从连接串解析出的 Postgres 配置（用于构造 Prisma 适配器） */
export interface PostgresConfig {
  connectionString: string
  schema: string
}

/** 解析 `DATABASE_URL`：取 `?schema=`，缺省 `public` */
export function loadPostgresConfigFromConnectionString(connectionString: string): PostgresConfig {
  let schema = DEFAULT_DATABASE_SCHEMA
  try {
    const url = new URL(connectionString)
    const fromQuery = url.searchParams.get('schema')
    if (fromQuery) {
      schema = fromQuery
    }
  } catch {
    // 非法连接串：原样交给下游（Prisma 会给出更准确的报错）
  }
  return { connectionString, schema }
}

/** 各仓生成的 Prisma 命名空间里、错误分类用到的 5 个错误类构造器 */
export interface PrismaNamespace {
  PrismaClientKnownRequestError: DatabaseErrorClass
  PrismaClientUnknownRequestError: DatabaseErrorClass
  PrismaClientValidationError: DatabaseErrorClass
  PrismaClientInitializationError: DatabaseErrorClass
  PrismaClientRustPanicError: DatabaseErrorClass
}

export type PrismaOperationKey =
  | 'known'
  | 'unknown'
  | 'validation'
  | 'initialization'
  | 'rustPanic'

/** 可选覆盖的 operation 标签（默认对齐统一口径） */
export type PrismaOperationLabels = Partial<Record<PrismaOperationKey, string>>

/** common 默认的统一 operation 标签 */
const DEFAULT_OPERATION_LABELS: Required<PrismaOperationLabels> = {
  known: '已知请求错误',
  unknown: '未知请求错误',
  validation: '参数校验错误',
  initialization: '初始化错误',
  rustPanic: '引擎崩溃',
}

interface Disconnectable {
  $disconnect?: () => Promise<void>
}

export interface PrismaDatabaseModuleParams<Client> {
  /** 各仓生成的 client 构造函数（只能由各仓经参数注入） */
  PrismaClient: new (...args: never[]) => Client
  /** 各仓生成的命名空间（`instanceof` 判定用） */
  PrismaNamespace: PrismaNamespace
  /** 从解析后的 Postgres 配置构造 Prisma 构造参数（如 `(pg) => new PrismaPg(pg, { schema: pg.schema })`） */
  adapter?: (postgres: PostgresConfig) => unknown
  /** 构造参数工厂（与 `adapter` 二选一；省略时等价于 `new PrismaClient()`） */
  createClientArgs?: (params: { postgres: PostgresConfig }) => unknown[]
  /** 可选：覆盖 operation 标签 */
  operationLabels?: PrismaOperationLabels
  /** 连接串环境变量名，默认 `DATABASE_URL` */
  connectionStringEnv?: string
}

export function createPrismaDatabaseModule<Client>(
  params: PrismaDatabaseModuleParams<Client>,
): DatabaseModule<Client> {
  const labels: Required<PrismaOperationLabels> = { ...DEFAULT_OPERATION_LABELS, ...params.operationLabels }
  const connectionStringEnv = params.connectionStringEnv ?? 'DATABASE_URL'

  return {
    createClient: (_params: DatabaseClientParams) => {
      const connectionString = process.env[connectionStringEnv] ?? ''
      const postgres = loadPostgresConfigFromConnectionString(connectionString)
      const args = params.adapter
        ? [params.adapter(postgres)]
        : (params.createClientArgs?.({ postgres }) ?? [])
      return Reflect.construct(params.PrismaClient, args) as Client
    },
    classifyError: (error) => {
      const hit = (ctor: DatabaseErrorClass, label: string) => (error instanceof ctor ? label : null)
      const namespace = params.PrismaNamespace
      const label =
        hit(namespace.PrismaClientKnownRequestError, labels.known) ??
        hit(namespace.PrismaClientUnknownRequestError, labels.unknown) ??
        hit(namespace.PrismaClientValidationError, labels.validation) ??
        hit(namespace.PrismaClientInitializationError, labels.initialization) ??
        hit(namespace.PrismaClientRustPanicError, labels.rustPanic)
      return label ? new SystemError(DATABASE_ERROR_STATUS, { operation: label }, label) : null
    },
    dispose: async (client) => {
      const target = client as unknown as Disconnectable
      if (typeof target.$disconnect === 'function') {
        await target.$disconnect()
      }
    },
  }
}
