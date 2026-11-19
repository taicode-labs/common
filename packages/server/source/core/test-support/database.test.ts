import { afterEach, describe, expect, it } from 'vitest'

import { CLEANABLE_ENVS, assertCleanableEnvironment } from '../modules/env/index.js'
import {
  assertTestDatabaseSchema,
  deriveTestDatabaseUrl,
  maskDatabaseUrl,
  resolveDatabaseTarget,
  resolveTestDatabase,
} from './database.js'

/** 稳定的测试夹具（含密码，用于验证脱敏） */
const APP_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=account'

/** 每个用例自行还原 env（`resolveTestDatabase` 会读 `process.env` 作为兜底） */
const ORIGINAL_ENV = { ...process.env }

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('resolveDatabaseTarget', () => {
  it('解析出四个连接维度（端口与 schema 按协议默认值补齐）', () => {
    expect(resolveDatabaseTarget(APP_URL)).toEqual({
      hostname: 'db.internal',
      port: '5432',
      database: 'taicode-labs',
      schema: 'account',
    })
  })

  it('未写端口时按 5432 补齐（否则 localhost 与 localhost:5432 会被误判为不同目标）', () => {
    expect(resolveDatabaseTarget('postgresql://postgres@localhost/db').port).toBe('5432')
  })

  it('未写 schema 时按 public 补齐', () => {
    expect(resolveDatabaseTarget('postgresql://postgres@localhost/db').schema).toBe('public')
  })

  it('连接串无法解析即抛错（不能把解析失败当成「不同的目标」放过去）', () => {
    expect(() => resolveDatabaseTarget('not-a-url')).toThrow(/无法解析连接串/)
  })
})

describe('deriveTestDatabaseUrl', () => {
  it('只改 schema，host / port / database 保持与应用完全一致', () => {
    const derived = resolveDatabaseTarget(deriveTestDatabaseUrl(APP_URL))

    expect(derived).toEqual({
      hostname: 'db.internal',
      port: '5432',
      database: 'taicode-labs',
      schema: 'account_test',
    })
  })

  it('应用 schema 已以 _test 结尾时拒绝：派生结果会与应用目标完全相同', () => {
    // 这是唯一需要「应用目标」才能发现的情况，因此固化成派生的一步。
    expect(() => deriveTestDatabaseUrl('postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=account_test')).toThrow(
      /派生出的测试目标会与应用目标完全相同/,
    )
  })

  it('保留密码与查询参数里的其它键', () => {
    const derived = new URL(deriveTestDatabaseUrl(`${APP_URL}&sslmode=require`))

    expect(derived.password).toBe('secret')
    expect(derived.searchParams.get('sslmode')).toBe('require')
  })
})

describe('maskDatabaseUrl', () => {
  it('隐藏密码（报错要能定位目标，但不能把密码写进 CI 日志）', () => {
    const masked = maskDatabaseUrl(APP_URL)

    expect(masked).not.toContain('secret')
    expect(masked).toContain('***')
    expect(masked).toContain('db.internal')
  })

  it('无法解析时给出占位而不是抛错（它只用于报错信息）', () => {
    expect(maskDatabaseUrl('not-a-url')).toBe('<无法解析的连接串>')
  })
})

describe('assertCleanableEnvironment（环境闸门）', () => {
  it.each(CLEANABLE_ENVS)('放行可清理环境 %s', (env) => {
    expect(() => assertCleanableEnvironment(env)).not.toThrow()
  })

  it('拒绝生产环境，并在错误里写明当前值与可接受值', () => {
    expect(() => assertCleanableEnvironment('production')).toThrow(/ENV="production"/)
  })

  it('拒绝未设置的空值（默认放行等于把守卫关掉）', () => {
    expect(() => assertCleanableEnvironment('')).toThrow(/<未设置>/)
  })
})

describe('assertTestDatabaseSchema（schema 闸门）', () => {
  it('放行 *_test', () => {
    expect(() => assertTestDatabaseSchema('postgresql://postgres@localhost/db?schema=account_test')).not.toThrow()
  })

  it('拒绝非 *_test（在同步 / 迁移 / 清理之前就失败）', () => {
    expect(() => assertTestDatabaseSchema(APP_URL)).toThrow(/account/)
  })
})

describe('resolveTestDatabase（两道闸门串联 + 派生）', () => {
  it('无任何变量时拒绝（猜测连接串在会清理数据的场景里不可接受）', () => {
    delete process.env.DATABASE_URL
    delete process.env.TEST_DATABASE_URL

    expect(() => resolveTestDatabase({ env: 'development' })).toThrow(/无法确定测试连接串/)
  })

  it('显式 TEST_DATABASE_URL 优先于派生', () => {
    process.env.DATABASE_URL = APP_URL
    process.env.TEST_DATABASE_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=explicit_test'

    expect(resolveTestDatabase({ env: 'development' })).toContain('explicit_test')
  })

  it('没有显式变量时由 DATABASE_URL 派生', () => {
    process.env.DATABASE_URL = APP_URL
    delete process.env.TEST_DATABASE_URL

    expect(resolveDatabaseTarget(resolveTestDatabase({ env: 'development' })).schema).toBe('account_test')
  })

  it('顺序：环境闸门先于 schema 闸门（生产环境下不先抱怨 schema 名）', () => {
    process.env.TEST_DATABASE_URL = APP_URL

    expect(() => resolveTestDatabase({ env: 'production' })).toThrow(/拒绝在 ENV="production"/)
  })

  it('通过闸门后返回可用的测试连接串', () => {
    process.env.DATABASE_URL = APP_URL
    delete process.env.TEST_DATABASE_URL

    const resolved = resolveTestDatabase({ env: 'development' })

    expect(resolveDatabaseTarget(resolved)).toEqual({
      hostname: 'db.internal',
      port: '5432',
      database: 'taicode-labs',
      schema: 'account_test',
    })
  })
})
