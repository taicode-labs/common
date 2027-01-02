import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'

import { UserError } from '@taicode/common-base'
import { defineService, defineStore } from '@taicode/common-core'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineCommand, defineOperation } from './define.js'
import { runCommand } from './run.js'

import type { AppEnv } from '@taicode/common-core'

const env = {
  ENV: 'test',
  API_PORT: '0',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/app?schema=command_test',
} satisfies AppEnv<object>

function capture(): { stream: Writable, text: () => string } {
  const chunks: Buffer[] = []
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      callback()
    },
  })
  return {
    stream,
    text: () => Buffer.concat(chunks).toString('utf8'),
  }
}

function createFixture() {
  const state = {
    disposed: 0,
    plugin: 0,
    secrets: [] as Array<string | undefined>,
  }
  const database = defineStore({
    name: 'database',
    create: () => ({ ready: true }),
    dispose: () => {
      state.disposed += 1
    },
  })
  const inspection = defineService({
    name: 'inspection',
    uses: [database] as const,
    create: ctx => ({ ready: ctx.stores.database.ready }),
  })
  const businessModules = {
    stores: [database],
    services: [inspection],
  } as const
  const command = defineCommand({
    manifest: {
      identity: {
        service: 'command-test',
        title: 'Command Test',
        version: '1.0.0',
      },
    },
    modules: {
      ...businessModules,
      commands: [
        defineOperation({
          name: 'inspect',
          summary: 'inspect service',
          uses: [inspection] as const,
          input: z.object({
            name: z.string(),
            tags: z.array(z.string()).default([]),
            enabled: z.boolean().default(false),
          }),
          options: [
            { key: 'name', flags: '--name <name>', description: 'name', required: true },
            { key: 'tags', flags: '--tag <tag>', description: 'tag', repeatable: true },
            { key: 'enabled', flags: '--enabled', description: 'enabled' },
          ],
          behavior: { dryRun: true, confirm: 'run inspect' },
          run: (context, input) => ({
            ready: context.services.inspection.ready,
            input,
            dryRun: context.dryRun,
            actor: context.actor.kind,
          }),
        }),
        defineOperation({
          name: 'group group leaf',
          summary: 'grouped leaf',
          uses: [] as const,
          input: z.object({}),
          secrets: [{
            name: 'token',
            description: 'token',
            prompt: 'Token',
          }],
          behavior: { needsContext: false },
          run: context => {
            state.secrets.push(context.secrets.token)
            return { accepted: true }
          },
        }),
        defineOperation({
          name: 'mutate',
          summary: 'mutating command',
          uses: [] as const,
          input: z.object({}),
          behavior: { destructive: true, needsContext: false },
          run: () => ({ changed: true }),
        }),
        defineOperation({
          name: 'precondition',
          summary: 'fails precondition',
          uses: [] as const,
          input: z.object({}),
          behavior: { needsContext: false },
          run: () => {
            throw new UserError('NOT_READY', undefined, 'not ready')
          },
        }),
        defineOperation({
          name: 'environment',
          summary: 'print environment',
          uses: [] as const,
          input: z.object({}),
          behavior: { needsContext: false },
          run: context => ({
            value: (context.env as unknown as Record<string, unknown>).COMMAND_CWD_VALUE,
          }),
        }),
      ],
    },
  })
  return { app: command, state }
}

describe('defineCommand', () => {
  const identity = {
    service: 'fixture',
    title: 'Fixture',
    version: '1.0.0',
  }

  it('只接受 manifest/modules，并要求 commands 数组', () => {
    expect(() => defineCommand(undefined as never)).toThrow(/需要定义对象/)
    expect(() => defineCommand({ modules: { commands: [] } } as never)).toThrow(/需要 manifest/)
    expect(() => defineCommand({ manifest: { identity }, modules: {} } as never)).toThrow(/modules\.commands 必须是数组/)
    expect(() => defineCommand({
      manifest: { identity },
      modules: { commands: {} as never },
    })).toThrow(/modules\.commands 必须是数组/)
    expect(() => defineCommand({
      manifest: { identity },
      modules: { commands: [] },
    })).not.toThrow()
  })

  it('要求 operation 引用的 service 已在本 CLI 的 modules.services 中声明', () => {
    const service = defineService({
      name: 'outside',
      create: () => ({}),
    })
    expect(() => defineCommand({
      manifest: { identity },
      modules: {
        commands: [
          defineOperation({
            name: 'inspect',
            summary: 'inspect',
            uses: [service] as const,
            input: z.object({}),
            run: () => null,
          }),
        ],
      },
    })).toThrow(/不在 modules\.services/)
  })
})

describe('runCommand', () => {
  it('解析位置参数、重复选项和布尔选项，并输出稳定 JSON', async () => {
    const { app, state } = createFixture()
    const stdout = capture()
    const stderr = capture()
    const exitCode = await runCommand(app, {
      argv: ['inspect', '--name', 'alpha', '--tag', 'one', '--tag', 'two', '--enabled', '--json', '--dry-run'],
      stdout: stdout.stream,
      stderr: stderr.stream,
      interactive: false,
      env,
    })

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout.text())).toEqual({
      ok: true,
      command: 'inspect',
      data: {
        ready: true,
        input: { name: 'alpha', tags: ['one', 'two'], enabled: true },
        dryRun: true,
        actor: 'local-cli',
      },
    })
    expect(stderr.text()).toBe('')
    expect(state.plugin).toBe(0)
    expect(state.disposed).toBe(1)
  })

  it('输入校验失败时返回退出码 2 和 JSON 错误', async () => {
    const { app } = createFixture()
    const stdout = capture()
    const stderr = capture()
    const exitCode = await runCommand(app, {
      argv: ['inspect', '--json'],
      stdout: stdout.stream,
      stderr: stderr.stream,
      interactive: false,
      env,
    })

    expect(exitCode).toBe(2)
    expect(JSON.parse(stdout.text())).toMatchObject({
      ok: false,
      command: '',
      error: { code: 'INVALID_USAGE' },
    })
    expect(stderr.text()).toBe('')
  })

  it('非交互环境拒绝需要确认的命令，返回退出码 4', async () => {
    const { app } = createFixture()
    const stdout = capture()
    const stderr = capture()
    const exitCode = await runCommand(app, {
      argv: ['mutate', '--non-interactive'],
      stdout: stdout.stream,
      stderr: stderr.stream,
      interactive: false,
      env,
    })

    expect(exitCode).toBe(4)
    expect(stderr.text()).toContain('CONFIRMATION_REQUIRED')
  })

  it('secret 可从 stdin 读取，且不进入输出', async () => {
    const { app, state } = createFixture()
    const stdout = capture()
    const stderr = capture()
    const exitCode = await runCommand(app, {
      argv: ['group', 'group', 'leaf', '--token-stdin', '--json'],
      stdin: Readable.from(['s3cr3t\n']),
      stdout: stdout.stream,
      stderr: stderr.stream,
      interactive: false,
      env,
    })

    expect(exitCode).toBe(0)
    expect(state.secrets).toEqual(['s3cr3t'])
    expect(stdout.text()).not.toContain('s3cr3t')
  })

  it('UserError 映射为前置条件失败退出码 3', async () => {
    const { app } = createFixture()
    const stdout = capture()
    const stderr = capture()
    const exitCode = await runCommand(app, {
      argv: ['precondition'],
      stdout: stdout.stream,
      stderr: stderr.stream,
      interactive: false,
      env,
    })

    expect(exitCode).toBe(3)
    expect(stderr.text()).toContain('not ready')
  })

  it('--cwd 使用与 server 相同的 env 分层读取指定项目目录', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'common-command-cwd-'))
    try {
      writeFileSync(join(cwd, '.env.dev'), 'COMMAND_CWD_VALUE=from-project-root\n')
      const { app } = createFixture()
      for (const argv of [
        ['--cwd', cwd, 'environment', '--json'],
        ['environment', '--cwd', cwd, '--json'],
      ]) {
        const stdout = capture()
        const stderr = capture()
        const exitCode = await runCommand(app, {
          argv,
          stdout: stdout.stream,
          stderr: stderr.stream,
          interactive: false,
        })

        expect(exitCode).toBe(0)
        expect(JSON.parse(stdout.text())).toMatchObject({
          ok: true,
          data: { value: 'from-project-root' },
        })
        expect(stderr.text()).toBe('')
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  it('--cwd 指向不存在的目录时返回输入错误', async () => {
    const { app } = createFixture()
    const stdout = capture()
    const stderr = capture()
    const cwd = join(tmpdir(), `common-command-missing-${Date.now()}`)
    const exitCode = await runCommand(app, {
      argv: ['--cwd', cwd, 'environment'],
      stdout: stdout.stream,
      stderr: stderr.stream,
      interactive: false,
    })

    expect(exitCode).toBe(2)
    expect(stderr.text()).toContain('INVALID_CWD')
  })
})
