import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadEnvironment } from './index.js'

const ORIGINAL_ENV = { ...process.env }
const ORIGINAL_CWD = process.cwd()
const TEMP_ROOTS: string[] = []

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
  process.chdir(ORIGINAL_CWD)
  for (const root of TEMP_ROOTS.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
  vi.resetModules()
})

/** 在临时目录里起一个项目根并写文件，然后切过去（`dotenv` 按 `process.cwd()` 解析相对路径） */
function useTempProject(files: Record<string, string>): void {
  const root = mkdtempSync(join(tmpdir(), 'common-env-'))
  TEMP_ROOTS.push(root)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content)
  }
  process.chdir(root)
}

describe('loadEnvironment · runtime（工具进程 / startServer）', () => {
  it('加载 .env.dev / .env / .env.local 三层，且逐层覆盖', () => {
    useTempProject({
      '.env.dev': 'PROBE_LAYER=dev\nPROBE_DEV_ONLY=yes\n',
      '.env': 'PROBE_LAYER=env\n',
      '.env.local': 'PROBE_LAYER=local\n',
    })
    delete process.env.PROBE_LAYER
    delete process.env.PROBE_DEV_ONLY

    loadEnvironment()

    expect(process.env.PROBE_LAYER).toBe('local')
    expect(process.env.PROBE_DEV_ONLY).toBe('yes')
  })

  it('不加载测试层（ENV 不是 test 时）', () => {
    useTempProject({ '.env.test': 'PROBE_TEST_ONLY=yes\n' })
    process.env.ENV = 'development'
    delete process.env.PROBE_TEST_ONLY

    loadEnvironment()

    expect(process.env.PROBE_TEST_ONLY).toBeUndefined()
  })

  it('ENV=test 时追加测试层', () => {
    useTempProject({ '.env.test': 'PROBE_TEST_ONLY=yes\n' })
    process.env.ENV = 'test'
    delete process.env.PROBE_TEST_ONLY

    loadEnvironment()

    expect(process.env.PROBE_TEST_ONLY).toBe('yes')
  })

  it('不给 ENV 时不兜底（运行期必须有明确身份）', () => {
    useTempProject({})
    delete process.env.ENV

    expect(loadEnvironment().ENV).toBe('')
  })
})

describe('loadEnvironment · test（测试入口）', () => {
  it('无条件加载测试层，不需要调用方先声明 ENV=test', () => {
    useTempProject({ '.env.test': 'PROBE_TEST_ONLY=yes\n' })
    process.env.ENV = 'development'
    delete process.env.PROBE_TEST_ONLY

    loadEnvironment({ mode: 'test' })

    expect(process.env.PROBE_TEST_ONLY).toBe('yes')
  })

  it('.env.test.local 覆盖 .env.test', () => {
    useTempProject({
      '.env.test': 'PROBE_LAYER=from-test\n',
      '.env.test.local': 'PROBE_LAYER=from-local\n',
    })
    delete process.env.PROBE_LAYER

    loadEnvironment({ mode: 'test' })

    expect(process.env.PROBE_LAYER).toBe('from-local')
  })

  it('没有任何 ENV 时兜底成 test', () => {
    useTempProject({})
    delete process.env.ENV

    expect(loadEnvironment({ mode: 'test' }).ENV).toBe('test')
  })

  it('已声明 ENV 时不被兜底改写', () => {
    useTempProject({})
    process.env.ENV = 'development'

    expect(loadEnvironment({ mode: 'test' }).ENV).toBe('development')
  })
})

describe('外部注入优先级（两种模式都必须成立）', () => {
  it('runtime：.env 不覆盖进程已注入的值', async () => {
    useTempProject({ '.env': 'PROBE_LAYER=from-file\n' })
    // 同上：外部注入的快照在模块 import 时建立，重新 import 才能模拟真实注入时机
    vi.resetModules()
    process.env.PROBE_LAYER = 'from-process'
    const fresh = await import('./index.js')

    fresh.loadEnvironment()

    expect(process.env.PROBE_LAYER).toBe('from-process')
  })

  it('test：线上注入的 ENV=production 不被 .env.test 顶掉（环境闸门因此仍会拒绝）', async () => {
    useTempProject({ '.env.test': 'ENV=test\n' })
    // EXTERNAL_ENV 是模块首次 import 时的快照，重新 import 才能模拟「进程启动前注入」
    vi.resetModules()
    process.env.ENV = 'production'
    const fresh = await import('./index.js')

    expect(fresh.loadEnvironment({ mode: 'test' }).ENV).toBe('production')
  })
})
