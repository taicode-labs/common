import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ENV_KEYS = [
  'LAYER',
  'OVERRIDE',
  'ONLY_DEV',
  'ONLY_ENV',
  'ONLY_LOCAL',
  'EXTERNAL_ONLY',
  'EXPORTED',
  'QUOTED',
  'MULTI',
  'HASHED',
]

describe('loadEnvFiles', () => {
  let previousCwd: string
  let directory: string

  beforeEach(() => {
    previousCwd = process.cwd()
    directory = mkdtempSync(join(tmpdir(), 'common-app-env-'))
    writeFileSync(join(directory, '.env.dev'), 'LAYER=dev\nONLY_DEV=dev\nOVERRIDE=dev\n')
    writeFileSync(join(directory, '.env'), 'LAYER=env\nONLY_ENV=env\nOVERRIDE=env\n')
    writeFileSync(join(directory, '.env.local'), 'LAYER=local\nONLY_LOCAL=local\nOVERRIDE=local\n')
    process.chdir(directory)
  })

  afterEach(() => {
    process.chdir(previousCwd)
    rmSync(directory, { recursive: true, force: true })
    for (const key of ENV_KEYS) {
      delete process.env[key]
    }
    vi.resetModules()
  })

  it('优先级：外部注入 > .env.local > .env > .env.dev', async () => {
    process.env.LAYER = 'external'
    process.env.EXTERNAL_ONLY = 'external'
    vi.resetModules()
    const { loadEnvFiles } = await import('./env.js')

    loadEnvFiles()

    expect(process.env.LAYER).toBe('external')
    expect(process.env.EXTERNAL_ONLY).toBe('external')
    expect(process.env.OVERRIDE).toBe('local')
    expect(process.env.ONLY_DEV).toBe('dev')
    expect(process.env.ONLY_ENV).toBe('env')
    expect(process.env.ONLY_LOCAL).toBe('local')
  })

  it('追加层（如 .env.test.local）优先级最高', async () => {
    writeFileSync(join(directory, '.env.test.local'), 'OVERRIDE=test-local\n')
    vi.resetModules()
    const { loadEnvFiles } = await import('./env.js')

    loadEnvFiles(['.env.test.local'])

    expect(process.env.OVERRIDE).toBe('test-local')
  })

  it('缺失文件不报错', async () => {
    rmSync(join(directory, '.env.local'))
    vi.resetModules()
    const { loadEnvFiles } = await import('./env.js')

    expect(() => loadEnvFiles()).not.toThrow()
    expect(process.env.ONLY_DEV).toBe('dev')
  })

  it('dotenv 语义：export 前缀 / 引号 / 转义 / 多行 / 行尾注释（与四家现状逐字一致）', async () => {
    writeFileSync(
      join(directory, '.env.local'),
      [
        'export EXPORTED=1',
        'QUOTED="a b"',
        'MULTI="line1\\nline2"',
        'HASHED=value # 行尾注释',
      ].join('\n'),
    )
    vi.resetModules()
    const { loadEnvFiles } = await import('./env.js')

    loadEnvFiles()

    expect(process.env.EXPORTED).toBe('1')
    expect(process.env.QUOTED).toBe('a b')
    expect(process.env.MULTI).toBe('line1\nline2')
    expect(process.env.HASHED).toBe('value')
  })
})
