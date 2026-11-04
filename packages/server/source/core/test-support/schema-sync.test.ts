import { execFileSync } from 'node:child_process'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetSchemaSyncState, syncTestSchemaStructure } from './schema-sync.js'

/**
 * `syncTestSchemaStructure()` 的护栏验证。
 *
 * 这里**必须** mock `node:child_process`，而且是本仓唯一合适的 mock：被测行为就是「要不要
 * 真的起一个子进程去写数据库」。不 mock 就只能对着真实 Prisma 跑，那样测的是 Prisma 而不
 * 是这三条护栏，还会在 CI 上真的动库。
 *
 * 与 mock 相配的是**真实调用** `resolveDatabaseTarget()`：schema 解析是纯函数，不该被替
 * 换，否则「闸门看的是不是真 schema」这件事就没人验证了。
 */
vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(),
}))

const mockedExec = vi.mocked(execFileSync)

/** 测试目标（`*_test` 结尾，会被同步） */
const TEST_URL = 'postgresql://postgres:pwd@localhost:5432/taicode?schema=account_test'
/** 应用目标（不以 `_test` 结尾，必须被跳过） */
const APP_URL = 'postgresql://postgres:pwd@localhost:5432/taicode?schema=account'

const OPTIONS = { command: 'pnpm', args: ['exec', 'prisma', 'migrate', 'deploy'] }

describe('syncTestSchemaStructure', () => {
  beforeEach(() => {
    mockedExec.mockReset()
    resetSchemaSyncState()
  })

  it('非 *_test schema 直接跳过，不起子进程', () => {
    syncTestSchemaStructure(APP_URL, OPTIONS)

    expect(mockedExec).not.toHaveBeenCalled()
  })

  it('*_test schema 用给定命令同步，并按本次目标覆盖 DATABASE_URL', () => {
    syncTestSchemaStructure(TEST_URL, OPTIONS)

    expect(mockedExec).toHaveBeenCalledTimes(1)
    const [command, args, options] = mockedExec.mock.calls[0] as [
      string,
      string[],
      { env: Record<string, string>; stdio: string },
    ]
    expect(command).toBe('pnpm')
    expect(args).toEqual(['exec', 'prisma', 'migrate', 'deploy'])
    expect(options.env.DATABASE_URL).toBe(TEST_URL)
    // 其余环境变量必须透传：丢了 PATH 子进程就起不来
    expect(options.env.PATH).toBe(process.env.PATH)
  })

  it('同一目标重复调用只真跑一次（去重按 命令 + 目标）', () => {
    syncTestSchemaStructure(TEST_URL, OPTIONS)
    syncTestSchemaStructure(TEST_URL, OPTIONS)

    expect(mockedExec).toHaveBeenCalledTimes(1)
  })

  it('不同工序（命令不同）各自同步一次', () => {
    syncTestSchemaStructure(TEST_URL, OPTIONS)
    syncTestSchemaStructure(TEST_URL, { command: 'npx', args: ['prisma', 'db', 'push'] })

    expect(mockedExec).toHaveBeenCalledTimes(2)
  })

  it('不同目标各自同步一次', () => {
    syncTestSchemaStructure(TEST_URL, OPTIONS)
    syncTestSchemaStructure(
      'postgresql://postgres:pwd@localhost:5432/taicode?schema=other_test',
      OPTIONS,
    )

    expect(mockedExec).toHaveBeenCalledTimes(2)
  })

  it('失败时抛出带命令与 hint 的错误，而不是静默继续', () => {
    mockedExec.mockImplementation(() => {
      throw new Error('P3005: schema is not empty')
    })

    expect(() =>
      syncTestSchemaStructure(TEST_URL, { ...OPTIONS, hint: '删掉 schema 重建' }),
    ).toThrow(/同步测试 schema "account_test" 失败[\s\S]*删掉 schema 重建[\s\S]*P3005/)
  })

  it('失败不登记去重，下一次装配会重试并如实再抛', () => {
    mockedExec.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(() => syncTestSchemaStructure(TEST_URL, OPTIONS)).toThrow()

    // 第二次应该真的再试一次（而不是因为「试过了」被静默跳过）
    syncTestSchemaStructure(TEST_URL, OPTIONS)

    expect(mockedExec).toHaveBeenCalledTimes(2)
  })

  it('cwd 缺省为 process.cwd()，显式传入时原样使用', () => {
    syncTestSchemaStructure(TEST_URL, OPTIONS)
    syncTestSchemaStructure(TEST_URL, { ...OPTIONS, cwd: '/tmp/pkg' })

    const first = mockedExec.mock.calls[0]?.[2] as { cwd: string }
    const second = mockedExec.mock.calls[1]?.[2] as { cwd: string }
    expect(first.cwd).toBe(process.cwd())
    expect(second.cwd).toBe('/tmp/pkg')
  })
})
