import { Writable } from 'node:stream'

import { runCommand } from '@taicode/common-command'
import { describe, expect, it } from 'vitest'

import { demoCommand } from './app.ts'

import type { AppEnv } from '@taicode/common-core'
import type { DemoEnv } from '@taicode/demo-core'

const env = {
  ENV: 'test',
  API_PORT: '0',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgres://demo:demo@localhost:5432/todo_demo?schema=todo_demo_test',
} satisfies AppEnv<DemoEnv>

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

async function invoke(argv: readonly string[]) {
  const stdout = capture()
  const stderr = capture()
  const exitCode = await runCommand(demoCommand, {
    argv: [...argv],
    stdout: stdout.stream,
    stderr: stderr.stream,
    interactive: false,
    env,
  })
  return { exitCode, stdout: stdout.text(), stderr: stderr.text() }
}

describe('Todo Demo command', () => {
  it('从共享 core 读取 seed 数据并输出稳定 JSON', async () => {
    const result = await invoke(['list', '--limit', '1', '--json'])

    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      command: 'list',
      data: [{ id: 'seed-milk', title: '买牛奶', done: false }],
    })
  })

  it('通过共享 todo service 创建待办', async () => {
    const result = await invoke(['create', '写 demo 文档', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      command: 'create',
      data: { title: '写 demo 文档', done: false },
    })
  })

  it('破坏性命令在非交互环境必须显式确认', async () => {
    const denied = await invoke(['remove', 'seed-milk', '--non-interactive'])
    const allowed = await invoke(['remove', 'seed-milk', '--yes', '--json'])

    expect(denied.exitCode).toBe(4)
    expect(denied.stderr).toContain('CONFIRMATION_REQUIRED')
    expect(allowed.exitCode).toBe(0)
    expect(JSON.parse(allowed.stdout)).toMatchObject({
      ok: true,
      data: { removed: true, todoId: 'seed-milk' },
    })
  })

  it('database migrate 走同一个 core 并输出可自动化的结果', async () => {
    const result = await invoke(['database', 'migrate', '--yes', '--json'])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      command: 'database migrate',
      data: { storage: 'memory', seededTodos: 2 },
    })
  })
})
