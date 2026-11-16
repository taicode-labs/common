import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * `base/boot` 的**环境无关闸门**：内核不得依赖 Node / React / MobX / Fastify / dotenv。
 *
 * 这些依赖只能出现在 adapter 里（server 的 env/HTTP、web 的 React/MobX）。
 * 后续任何往内核里塞环境依赖的改动都会让这条测试失败。
 */

const BOOT_DIR = dirname(fileURLToPath(import.meta.url))
const SPECIFIER_PATTERN = /(?:from\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g

function listTypeScriptFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...listTypeScriptFiles(path))
      continue
    }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(path)
    }
  }
  return files
}

describe('base/boot 环境边界', () => {
  it('内核只使用相对导入，不引入任何环境依赖', () => {
    const files = listTypeScriptFiles(BOOT_DIR)
    expect(files.length).toBeGreaterThan(0)

    const violations: string[] = []
    for (const file of files) {
      const label = relative(BOOT_DIR, file)
      const source = readFileSync(file, 'utf8')

      for (const match of source.matchAll(SPECIFIER_PATTERN)) {
        const specifier = match[1]
        if (!specifier.startsWith('.')) {
          violations.push(`${label} -> ${specifier}：内核不得引入外部依赖`)
        }
      }

      if (/\bprocess\./.test(source)) {
        violations.push(`${label}：内核不得读取 process`)
      }
    }

    expect(violations).toEqual([])
  })
})
