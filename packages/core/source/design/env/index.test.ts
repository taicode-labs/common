import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { CLEANABLE_ENVS, assertCleanableEnvironment, loadEnvironment } from './index.js'

const ORIGINAL_ENV = { ...process.env }

/** 每个用例自行还原 env：闸门读的是 `process.env`，`loadEnvironment` 也会写回文件里的值 */
afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

const TEST_URL = 'postgresql://postgres:secret@localhost:5432/taicode-labs?schema=notice_test'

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

describe('loadEnvironment({ mode: "test" }) 内置闸门', () => {
  it('两道闸门都通过时返回 env', () => {
    process.env.ENV = 'test'
    process.env.DATABASE_URL = TEST_URL

    expect(loadEnvironment({ mode: 'test' })).toMatchObject({ ENV: 'test', DATABASE_URL: TEST_URL })
  })

  it('外部注入 ENV=production 时直接失败（不能靠 .env.test 顶掉线上身份）', () => {
    process.env.ENV = 'production'
    process.env.DATABASE_URL = TEST_URL

    expect(() => loadEnvironment({ mode: 'test' })).toThrow(/ENV="production"/)
  })

  it('DATABASE_URL 不是 *_test 时直接失败（在同步 / 清理之前）', () => {
    process.env.ENV = 'test'
    process.env.DATABASE_URL = 'postgresql://postgres:secret@localhost:5432/taicode-labs?schema=notice'

    expect(() => loadEnvironment({ mode: 'test' })).toThrow(/schema "notice"/)
  })

  it('DATABASE_URL 为空时直接失败（不猜、不回退到应用连接串）', () => {
    process.env.ENV = 'test'
    process.env.DATABASE_URL = ''

    expect(() => loadEnvironment({ mode: 'test' })).toThrow(/测试连接串为空/)
  })

  it('runtime 模式不跑测试闸门：生产环境照常加载', () => {
    process.env.ENV = 'production'
    process.env.DATABASE_URL = 'postgresql://postgres:secret@localhost:5432/taicode-labs?schema=notice'

    expect(loadEnvironment()).toMatchObject({ ENV: 'production' })
  })
})

describe('loadEnvironment({ cwd })', () => {
  it('从指定项目目录按开发层顺序加载，不依赖进程当前目录', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'common-env-'))
    try {
      writeFileSync(join(cwd, '.env.dev'), [
        'COMMON_CWD_DEV=dev',
        'COMMON_CWD_ORDER=dev',
      ].join('\n'))
      writeFileSync(join(cwd, '.env'), [
        'COMMON_CWD_ORDER=file',
        'COMMON_CWD_FILE=file',
      ].join('\n'))
      writeFileSync(join(cwd, '.env.local'), [
        'COMMON_CWD_ORDER=local',
        'COMMON_CWD_LOCAL=local',
      ].join('\n'))

      loadEnvironment({ cwd })

      expect(process.env.COMMON_CWD_DEV).toBe('dev')
      expect(process.env.COMMON_CWD_FILE).toBe('file')
      expect(process.env.COMMON_CWD_ORDER).toBe('local')
      expect(process.env.COMMON_CWD_LOCAL).toBe('local')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})
