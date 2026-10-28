import { describe, expect, it } from 'vitest'

import {
  createPrismaDatabaseModule,
  DATABASE_ERROR_STATUS,
  DEFAULT_DATABASE_SCHEMA,
  loadPostgresConfigFromConnectionString,
} from './database.js'
import { SystemError } from './errors.js'
import { createRecordingLogger, createTestConfigEnv } from './test-support.js'

import type { PrismaNamespace } from './database.js'

/**
 * 数据层默认实现（设计 §3.1 ③ / §3.2 / 调研 D）。
 *
 * 连接串 `DATABASE_URL` 由框架在配置前直接读 env；`createClient` **构造但不建连**（规则 A）；
 * 生成的 Prisma client **只能由各仓注入**（common 不引用 `@prisma/client`）。
 */

const NAMESPACE: PrismaNamespace = {
  PrismaClientKnownRequestError: class extends Error {},
  PrismaClientUnknownRequestError: class extends Error {},
  PrismaClientValidationError: class extends Error {},
  PrismaClientInitializationError: class extends Error {},
  PrismaClientRustPanicError: class extends Error {},
}

class FakeClient {
  public static lastArgs: unknown[] = []
  public disconnected = false
  public constructor(...args: unknown[]) {
    FakeClient.lastArgs = args
  }

  public async $disconnect(): Promise<void> {
    this.disconnected = true
  }
}

const CLIENT_PARAMS = { log: createRecordingLogger(), env: createTestConfigEnv() }

describe('loadPostgresConfigFromConnectionString', () => {
  it('解析 ?schema=，缺省 public', () => {
    expect(loadPostgresConfigFromConnectionString('postgres://u:p@h:5432/db?schema=tenant')).toEqual({
      connectionString: 'postgres://u:p@h:5432/db?schema=tenant',
      schema: 'tenant',
    })
    expect(loadPostgresConfigFromConnectionString('postgres://u:p@h:5432/db')).toEqual({
      connectionString: 'postgres://u:p@h:5432/db',
      schema: DEFAULT_DATABASE_SCHEMA,
    })
  })

  it('非法连接串原样透传、schema 回落 public（交给下游报错）', () => {
    expect(loadPostgresConfigFromConnectionString('not-a-url')).toEqual({
      connectionString: 'not-a-url',
      schema: DEFAULT_DATABASE_SCHEMA,
    })
  })
})

describe('createPrismaDatabaseModule', () => {
  it('createClient 只构造：用注入的构造函数与 createClientArgs，不建连', async () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/db?schema=tenant'
    try {
      const seen: unknown[] = []
      const database = createPrismaDatabaseModule({
        PrismaClient: FakeClient,
        PrismaNamespace: NAMESPACE,
        createClientArgs: ({ postgres }) => {
          seen.push(postgres)
          return [{ adapter: postgres }]
        },
      })

      const client = await database.createClient(CLIENT_PARAMS)

      expect(client).toBeInstanceOf(FakeClient)
      expect(seen).toEqual([{ connectionString: 'postgres://u:p@h:5432/db?schema=tenant', schema: 'tenant' }])
      expect(FakeClient.lastArgs).toEqual([
        { adapter: { connectionString: 'postgres://u:p@h:5432/db?schema=tenant', schema: 'tenant' } },
      ])
    } finally {
      delete process.env.DATABASE_URL
    }
  })

  it('createClientArgs 生效（构造参数数组）；省略时等价于 new PrismaClient()', async () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/db?schema=tenant'
    try {
      const database = createPrismaDatabaseModule({
        PrismaClient: FakeClient,
        PrismaNamespace: NAMESPACE,
        createClientArgs: ({ postgres }) => [{ schema: postgres.schema }],
      })
      await database.createClient(CLIENT_PARAMS)
      expect(FakeClient.lastArgs).toEqual([{ schema: 'tenant' }])

      const bare = createPrismaDatabaseModule({ PrismaClient: FakeClient, PrismaNamespace: NAMESPACE })
      await bare.createClient(CLIENT_PARAMS)
      expect(FakeClient.lastArgs).toEqual([])
    } finally {
      delete process.env.DATABASE_URL
    }
  })

  it('connectionStringEnv 可覆盖连接串环境变量名', async () => {
    process.env.PG_URL = 'postgres://u:p@h:5432/db?schema=custom'
    try {
      const seen: Array<{ schema: string }> = []
      const database = createPrismaDatabaseModule({
        PrismaClient: FakeClient,
        PrismaNamespace: NAMESPACE,
        connectionStringEnv: 'PG_URL',
        createClientArgs: ({ postgres }) => {
          seen.push({ schema: postgres.schema })
          return []
        },
      })

      await database.createClient(CLIENT_PARAMS)

      expect(seen).toEqual([{ schema: 'custom' }])
    } finally {
      delete process.env.PG_URL
    }
  })

  it('classifyError 命中 5 类错误 → SystemError(DATABASE_ERROR)，未命中 → null', () => {
    const database = createPrismaDatabaseModule({ PrismaClient: FakeClient, PrismaNamespace: NAMESPACE })

    const known = database.classifyError(new NAMESPACE.PrismaClientKnownRequestError())
    expect(SystemError.is(known)).toBe(true)
    expect(known?.type).toBe(DATABASE_ERROR_STATUS)
    expect(known?.context?.operation).toBe('已知请求错误')

    expect(database.classifyError(new NAMESPACE.PrismaClientUnknownRequestError())?.context?.operation).toBe(
      '未知请求错误',
    )
    expect(database.classifyError(new NAMESPACE.PrismaClientValidationError())?.context?.operation).toBe('参数校验错误')
    expect(database.classifyError(new NAMESPACE.PrismaClientInitializationError())?.context?.operation).toBe('初始化错误')
    expect(database.classifyError(new NAMESPACE.PrismaClientRustPanicError())?.context?.operation).toBe('引擎崩溃')
    expect(database.classifyError(new Error('plain'))).toBeNull()
  })

  it('operationLabels 可覆盖默认标签', () => {
    const database = createPrismaDatabaseModule({
      PrismaClient: FakeClient,
      PrismaNamespace: NAMESPACE,
      operationLabels: { known: 'ClientKnown' },
    })

    expect(database.classifyError(new NAMESPACE.PrismaClientKnownRequestError())?.context?.operation).toBe(
      'ClientKnown',
    )
  })

  it('dispose 调用 $disconnect()', async () => {
    const database = createPrismaDatabaseModule({ PrismaClient: FakeClient, PrismaNamespace: NAMESPACE })

    const client = await database.createClient(CLIENT_PARAMS)
    await database.dispose?.(client)

    expect((client as unknown as FakeClient).disconnected).toBe(true)
  })
})
