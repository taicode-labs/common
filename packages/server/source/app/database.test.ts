import { SystemError } from '@taicode/common-base'
import { describe, expect, it } from 'vitest'

import { createPrismaDatabaseModule } from './database.js'

import type { ConfigModule, PrismaErrorConstructors } from './index.js'

const TEST_CONFIG: ConfigModule = { loadConfig: () => ({ debug: false, port: 0 }) }

const NAMESPACE: PrismaErrorConstructors = {
  PrismaClientKnownRequestError: class extends Error {},
  PrismaClientUnknownRequestError: class extends Error {},
  PrismaClientValidationError: class extends Error {},
  PrismaClientInitializationError: class extends Error {},
  PrismaClientRustPanicError: class extends Error {},
}

class Client {
  public static lastArgs: unknown[] = []
  public disconnected = false
  public constructor(...args: unknown[]) {
    Client.lastArgs = args
  }
  public async $disconnect(): Promise<void> {
    this.disconnected = true
  }
}

describe('createPrismaDatabaseModule', () => {
  it('createClient 使用注入的构造函数与参数工厂（common 不依赖 @prisma/client）', async () => {
    const database = createPrismaDatabaseModule({
      PrismaClient: Client,
      PrismaNamespace: NAMESPACE,
      createClientArgs: (params) => [{ adapter: params.postgresConfig }],
    })

    const client = await database.createClient({ config: TEST_CONFIG, postgresConfig: { schema: 'test' } })

    expect(client).toBeInstanceOf(Client)
    expect(Client.lastArgs).toEqual([{ adapter: { schema: 'test' } }])
  })

  it('省略 createClientArgs 时等价于 new PrismaClient()', async () => {
    const database = createPrismaDatabaseModule({ PrismaClient: Client, PrismaNamespace: NAMESPACE })
    await database.createClient({ config: TEST_CONFIG, postgresConfig: undefined })
    expect(Client.lastArgs).toEqual([])
  })

  it('classifyError 命中 5 类错误时返回 SystemError(DATABASE_ERROR)，未命中返回 null', () => {
    const database = createPrismaDatabaseModule({ PrismaClient: Client, PrismaNamespace: NAMESPACE })

    const known = database.classifyError(new NAMESPACE.PrismaClientKnownRequestError())
    expect(SystemError.is(known)).toBe(true)
    expect(known?.type).toBe('DATABASE_ERROR')
    expect(known?.context?.operation).toBe('已知请求错误')

    expect(database.classifyError(new NAMESPACE.PrismaClientRustPanicError())?.context?.operation).toBe('引擎崩溃')
    expect(database.classifyError(new Error('plain'))).toBeNull()
  })

  it('operationLabels 可覆盖默认标签', () => {
    const database = createPrismaDatabaseModule({
      PrismaClient: Client,
      PrismaNamespace: NAMESPACE,
      operationLabels: { known: 'ClientKnown' },
    })
    expect(database.classifyError(new NAMESPACE.PrismaClientKnownRequestError())?.context?.operation).toBe('ClientKnown')
  })

  it('dispose 调用 db.$disconnect()', async () => {
    const database = createPrismaDatabaseModule({ PrismaClient: Client, PrismaNamespace: NAMESPACE })
    const client = await database.createClient({ config: TEST_CONFIG, postgresConfig: undefined })
    await database.dispose?.(client)
    expect(client.disconnected).toBe(true)
  })
})
