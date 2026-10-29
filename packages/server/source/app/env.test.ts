import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * env 加载契约（设计 §3.1 ①）。
 *
 * 固定约定：`.env.dev` < `.env` < `.env.local`（外部注入最高），`ENV=test` 追加 `.env.test.local`；
 * 固定读取 `ENV` / `API_PORT` / `LOG_LEVEL`，端口**只读 `API_PORT`，绝不回退 `PORT`**。
 */

const ENV_KEYS = [
  'LAYER',
  'OVERRIDE',
  'ONLY_DEV',
  'ONLY_ENV',
  'ONLY_LOCAL',
  'EXTERNAL_ONLY',
  'ONLY_TEST',
  'EXPORTED',
  'QUOTED',
  'MULTI',
  'HASHED',
  'ENV',
  'API_PORT',
  'PORT',
  'LOG_LEVEL',
]

function clearEnvKeys(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key]
  }
}

/** 重新求值 `env.js`（`EXTERNAL_ENV` 快照在模块首次求值时抓取） */
async function importEnvModule(): Promise<typeof import('./env.js')> {
  vi.resetModules()
  return import('./env.js')
}

describe('env 加载（设计 §3.1 ①）', () => {
  let previousCwd: string
  let directory: string

  beforeEach(() => {
    previousCwd = process.cwd()
    directory = mkdtempSync(join(tmpdir(), 'common-app-env-'))
    writeFileSync(join(directory, '.env.dev'), 'LAYER=dev\nONLY_DEV=dev\nOVERRIDE=dev\n')
    writeFileSync(join(directory, '.env'), 'LAYER=env\nONLY_ENV=env\nOVERRIDE=env\n')
    writeFileSync(join(directory, '.env.local'), 'LAYER=local\nONLY_LOCAL=local\nOVERRIDE=local\n')
    process.chdir(directory)
    clearEnvKeys()
  })

  afterEach(() => {
    process.chdir(previousCwd)
    rmSync(directory, { recursive: true, force: true })
    clearEnvKeys()
    vi.resetModules()
  })

  it('分层优先级：外部注入 > .env.local > .env > .env.dev', async () => {
    process.env.LAYER = 'external'
    process.env.EXTERNAL_ONLY = 'external'
    const { loadEnvFiles } = await importEnvModule()

    loadEnvFiles()

    expect(process.env.LAYER).toBe('external')
    expect(process.env.EXTERNAL_ONLY).toBe('external')
    expect(process.env.OVERRIDE).toBe('local')
    expect(process.env.ONLY_DEV).toBe('dev')
    expect(process.env.ONLY_ENV).toBe('env')
    expect(process.env.ONLY_LOCAL).toBe('local')
  })

  it('追加层（如 .env.test.local）优先级最高', async () => {
    writeFileSync(join(directory, '.env.test.local'), 'OVERRIDE=test-local\nONLY_TEST=1\n')
    const { loadEnvFiles } = await importEnvModule()

    loadEnvFiles(['.env.test.local'])

    expect(process.env.OVERRIDE).toBe('test-local')
    expect(process.env.ONLY_TEST).toBe('1')
  })

  it('缺失的 env 文件不报错，已有层照常生效', async () => {
    rmSync(join(directory, '.env.local'))
    const { loadEnvFiles } = await importEnvModule()

    expect(() => loadEnvFiles()).not.toThrow()
    expect(process.env.ONLY_DEV).toBe('dev')
    expect(process.env.OVERRIDE).toBe('env')
  })

  it('dotenv 语义：export 前缀 / 引号 / 转义 / 多行 / 行尾注释（与四家现状逐字一致）', async () => {
    writeFileSync(
      join(directory, '.env.local'),
      ['export EXPORTED=1', 'QUOTED="a b"', 'MULTI="line1\\nline2"', 'HASHED=value # 行尾注释'].join('\n'),
    )
    const { loadEnvFiles } = await importEnvModule()

    loadEnvFiles()

    expect(process.env.EXPORTED).toBe('1')
    expect(process.env.QUOTED).toBe('a b')
    expect(process.env.MULTI).toBe('line1\nline2')
    expect(process.env.HASHED).toBe('value')
  })

  it('loadRuntimeEnvFiles：ENV=test 时追加 .env.test.local', async () => {
    writeFileSync(join(directory, '.env.dev'), 'LAYER=dev\nOVERRIDE=dev\nENV=test\nAPI_PORT=4321\n')
    writeFileSync(join(directory, '.env.test.local'), 'LOG_LEVEL=debug\nONLY_TEST=1\n')
    const { loadRuntimeEnvFiles } = await importEnvModule()

    const env = loadRuntimeEnvFiles()

    expect(env.ENV).toBe('test')
    expect(env.API_PORT).toBe('4321')
    expect(env.LOG_LEVEL).toBe('debug')
    expect(process.env.ONLY_TEST).toBe('1')
  })

  it('loadRuntimeEnvFiles：ENV 非 test 时不加载 .env.test.local', async () => {
    writeFileSync(join(directory, '.env.local'), 'ENV=development\n')
    writeFileSync(join(directory, '.env.test.local'), 'LOG_LEVEL=debug\nONLY_TEST=1\n')
    const { loadRuntimeEnvFiles } = await importEnvModule()

    const env = loadRuntimeEnvFiles()

    expect(env.ENV).toBe('development')
    expect(env.LOG_LEVEL).toBe('info')
    expect(process.env.ONLY_TEST).toBeUndefined()
  })

  it('固定读取：只认 API_PORT（绝不回退 PORT），LOG_LEVEL 默认 info，ENV 缺省空串', async () => {
    process.env.PORT = '9999'
    const { resolveConfigEnv } = await importEnvModule()

    const env = resolveConfigEnv()

    expect(env.API_PORT).toBe('')
    expect(env.LOG_LEVEL).toBe('info')
    expect(env.ENV).toBe('')
  })

  it('公共常量：默认日志级别可导出', async () => {
    const { DEFAULT_LOG_LEVEL } = await importEnvModule()

    expect(DEFAULT_LOG_LEVEL).toBe('info')
  })

  it('分层顺序由行为决定：.env.local 覆盖 .env 覆盖 .env.dev（不暴露内部层名常量）', async () => {
    writeFileSync(join(directory, '.env.dev'), 'LAYER=dev\n')
    writeFileSync(join(directory, '.env'), 'LAYER=env\n')
    writeFileSync(join(directory, '.env.local'), 'LAYER=local\n')
    const { loadEnvFiles } = await importEnvModule()

    loadEnvFiles()

    expect(process.env.LAYER).toBe('local')
  })
})
