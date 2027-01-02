import { describe, expect, it } from 'vitest'

import { assertTestDatabaseSchema, resolveDatabaseTarget } from './database.js'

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
    expect(() => resolveDatabaseTarget('not-a-url')).toThrow(/无法解析 DATABASE_URL/)
  })

  it('报错不回显连接串本身（它含密码，错误文本常被原样贴进 issue / CI 日志）', () => {
    let message = ''
    try {
      resolveDatabaseTarget('postgresql://postgres:secret@')
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }

    expect(message).toContain('无法解析 DATABASE_URL')
    expect(message).not.toContain('secret')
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