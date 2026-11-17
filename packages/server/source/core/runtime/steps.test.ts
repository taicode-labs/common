import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { resolveAppEnv } from './steps.js'

/**
 * 运行时层的**依赖图闸门**：`core/runtime/**` 不得依赖 Fastify / API 层 / 浏览器或 Node 环境。
 *
 * 这是 P4 的验收条件：边界不靠约定，靠一条会失败的测试。
 */

const RUNTIME_DIR = dirname(fileURLToPath(import.meta.url))

/** 匹配 `import ... from 'x'` / `export ... from 'x'` / `import('x')` / `import 'x'` */
const SPECIFIER_PATTERN = /(?:from\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g

function listTypeScriptFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...listTypeScriptFiles(path))
      continue
    }
    if (!entry.name.endsWith('.ts') || entry.name.endsWith('.test.ts')) {
      continue
    }
    files.push(path)
  }
  return files
}

function importSpecifiers(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return [...source.matchAll(SPECIFIER_PATTERN)].map(match => match[1])
}

/**
 * 返回违规原因；`undefined` 表示允许。
 *
 * 允许的相对导入只有：
 * - `./...`：运行时内部模块；
 * - `../env.js`：env 是运行时输入（P5 提取内核时改为 adapter 注入）；
 * - `../test-support/...`：测试数据装载仍是运行时的配套工具（P5 再拆）。
 */
function violationReason(specifier: string): string | undefined {
  if (specifier.startsWith('.')) {
    if (!specifier.startsWith('../')) {
      return undefined
    }
    if (specifier === '../env.js' || specifier.startsWith('../test-support/')) {
      return undefined
    }
    return '运行时不得向上引用 API 层 / 模块 / 入口'
  }

  if (specifier === '@taicode/common-base' || specifier.startsWith('@taicode/common-base/')) {
    return undefined
  }

  return '运行时不得引入额外的外部依赖（Fastify / React / MobX / Node 环境等）'
}

describe('core/runtime 依赖边界', () => {
  it('不依赖 Fastify、API 层或额外外部运行时', () => {
    const files = listTypeScriptFiles(RUNTIME_DIR)
    expect(files.length).toBeGreaterThan(0)

    const violations = files.flatMap(file =>
      importSpecifiers(file)
        .map(specifier => ({ file: relative(RUNTIME_DIR, file), specifier, reason: violationReason(specifier) }))
        .filter((entry): entry is { file: string; specifier: string; reason: string } => entry.reason !== undefined)
        .map(entry => `${entry.file} -> ${entry.specifier}：${entry.reason}`),
    )

    expect(violations).toEqual([])
  })
})

describe('resolveAppEnv', () => {
  it('透传 process.env 字符串，并由 base 覆盖固定约定键', () => {
    process.env.TAICODE_TEST_EXTRA = 'extra'
    process.env.TAICODE_TEST_OVERRIDE = 'from-env'
    try {
      const base = {
        ENV: 'test',
        API_PORT: '3001',
        LOG_LEVEL: 'debug',
        DATABASE_URL: 'file:test.db',
        TAICODE_TEST_OVERRIDE: 'from-base',
      }
      const env = resolveAppEnv<Record<string, string>>(base)

      expect(env.TAICODE_TEST_EXTRA).toBe('extra')
      expect(env.TAICODE_TEST_OVERRIDE).toBe('from-base')
      expect(env.API_PORT).toBe('3001')
    } finally {
      delete process.env.TAICODE_TEST_EXTRA
      delete process.env.TAICODE_TEST_OVERRIDE
    }
  })
})
