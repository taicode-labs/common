import { describe, expect, it } from 'vitest'

import { CLEANABLE_ENVS, assertCleanableEnvironment } from '../design/env/index.js'
import { assertTestDatabaseSchema, maskDatabaseUrl, resolveDatabaseTarget } from './database.js'

/** 稳定的测试夹具（含密码，用于验证脱敏） */
const APP_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=account'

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

  it('连接串为空时明确报「去 .env.test 配 DATABASE_URL」，而不是猜一个目标', () => {
    expect(() => assertTestDatabaseSchema('')).toThrow(/\.env\.test/)
  })
})