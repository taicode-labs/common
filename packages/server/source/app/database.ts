import { SystemError } from '@taicode/common-base'

import type { DatabaseClientParams, DatabaseModule, PrismaErrorConstructors, PrismaOperationLabels } from './module.js'

/** common 默认的统一 operation 标签（design §2.3：抽进 common 时统一口径） */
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

export interface PrismaDatabaseModuleParams<Ctor extends new (...args: never[]) => unknown> {
  /**
   * 各仓生成的 client 构造函数（`@prisma/generated/*`）——**只能由各仓经参数注入**，
   * common 不引用任何具体生成产物（决策 #8）。
   */
  PrismaClient: Ctor
  /**
   * 各仓生成的命名空间（`instanceof` 判定用；跨包 `instanceof` 不可靠，决策 #9）。
   */
  PrismaNamespace: PrismaErrorConstructors
  /** 可选：覆盖 operation 标签；不传则用 common 默认集 */
  operationLabels?: PrismaOperationLabels
  /**
   * 可选：构造 Prisma client 的参数工厂。
   *
   * common **不依赖** `@prisma/client` 与其驱动适配器（如 `@prisma/adapter-pg`），
   * 由调用方注入构造参数，例如：
   *
   * ```ts
   * createClientArgs: (params) => [
   *   { adapter: new PrismaPg(params.postgresConfig, { schema: (params.postgresConfig as { schema: string }).schema }) },
   * ]
   * ```
   *
   * 省略时等价于 `new PrismaClient()`（要求传入的 `PrismaClient` 自身可完成连接）。
   */
  createClientArgs?: (params: DatabaseClientParams) => unknown[]
}

/**
 * `database` 模块的默认实现：Prisma（design §3.3 / 调研 D）。
 *
 * 返回类型即 `defineServer<Db>` 的 `Db`，调用方据此**推断**类型、无需强转（决策 10-2）。
 */
export function createPrismaDatabaseModule<Ctor extends new (...args: never[]) => unknown>(
  params: PrismaDatabaseModuleParams<Ctor>,
): DatabaseModule<InstanceType<Ctor>> {
  const labels: Required<PrismaOperationLabels> = { ...DEFAULT_OPERATION_LABELS, ...params.operationLabels }

  return {
    name: 'database',
    createClient: (clientParams) => {
      const args = params.createClientArgs ? params.createClientArgs(clientParams) : []
      return Reflect.construct(params.PrismaClient, args) as InstanceType<Ctor>
    },
    classifyError: (error) => {
      const hit = (Ctor: new (...args: never[]) => unknown, label: string) => (error instanceof Ctor ? label : null)
      const namespace = params.PrismaNamespace
      const label =
        hit(namespace.PrismaClientKnownRequestError, labels.known) ??
        hit(namespace.PrismaClientUnknownRequestError, labels.unknown) ??
        hit(namespace.PrismaClientValidationError, labels.validation) ??
        hit(namespace.PrismaClientInitializationError, labels.initialization) ??
        hit(namespace.PrismaClientRustPanicError, labels.rustPanic)
      return label ? new SystemError('DATABASE_ERROR', { operation: label }, label) : null
    },
    dispose: async (db) => {
      const target = db as unknown as Disconnectable
      if (typeof target.$disconnect === 'function') {
        await target.$disconnect()
      }
    },
  }
}
