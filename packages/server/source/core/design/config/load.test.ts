import { describe, expect, it, vi } from 'vitest'

import { silentLogger } from '../../test-support/logger.js'
import { getModuleDefinition } from '../unit/define.js'
import { loadConfig } from './load.js'

import type { ConfigUnit } from '../unit/define.js'
import type { LoggerLike } from '../unit/types.js'

interface DemoConfig {
  enabled: boolean
  url: string | null
}

const FALLBACK: DemoConfig = { enabled: false, url: null }

function createContext(warn: LoggerLike['warn']) {
  return { log: { ...silentLogger, warn }, env: {}, stores: {} }
}

/** 直接跑单元定义里的 `create`：与装配器调用的是同一个函数 */
async function loadOnce(unit: ConfigUnit, ctx: unknown): Promise<unknown> {
  return getModuleDefinition(unit).create(ctx)
}

function parseStrict(raw: unknown): DemoConfig {
  if (typeof raw !== 'object' || raw === null || !('url' in raw) || typeof raw.url !== 'string') {
    throw new Error('invalid config')
  }
  return { enabled: true, url: raw.url }
}

describe('loadConfig', () => {
  it('产出普通 config 单元（name / kind 与外层机制一致）', () => {
    const unit = loadConfig({ name: 'demo', fallback: FALLBACK, parse: parseStrict, load: async () => null })

    expect(unit.kind).toBe('config')
    expect(unit.name).toBe('demo')
  })

  it('数据源返回 null / undefined 时直接回退 fallback，不告警', async () => {
    const warn = vi.fn()
    const ctx = createContext(warn)

    for (const empty of [null, undefined]) {
      const unit = loadConfig({ name: 'demo', fallback: FALLBACK, parse: parseStrict, load: async () => empty })
      await expect(loadOnce(unit, ctx)).resolves.toEqual(FALLBACK)
    }

    expect(warn).not.toHaveBeenCalled()
  })

  it('parse 成功时采用 parse 的归一结果', async () => {
    const unit = loadConfig({
      name: 'demo',
      fallback: FALLBACK,
      parse: parseStrict,
      load: async () => ({ url: 'https://demo.example.com' }),
    })

    const loaded = await loadOnce(unit, createContext(vi.fn()))

    expect(loaded).toEqual({ enabled: true, url: 'https://demo.example.com' })
  })

  it('parse 失败时记一条 warn 并回退 fallback（配置写坏不拖垮进程）', async () => {
    const warn = vi.fn()
    const unit = loadConfig({
      name: 'demo',
      fallback: FALLBACK,
      parse: parseStrict,
      load: async () => ({ url: 42 }),
    })

    await expect(loadOnce(unit, createContext(warn))).resolves.toEqual(FALLBACK)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatchObject({ stage: 'config', key: 'demo' })
  })

  it('每次刷新都会重新执行 load（读到数据源的当前状态）', async () => {
    const source = { value: { url: 'https://first.example.com' } }
    const unit = loadConfig({
      name: 'demo',
      fallback: FALLBACK,
      parse: parseStrict,
      load: async () => source.value,
    })
    const ctx = createContext(vi.fn())

    await expect(loadOnce(unit, ctx)).resolves.toEqual({ enabled: true, url: 'https://first.example.com' })

    source.value = { url: 'https://second.example.com' }
    await expect(loadOnce(unit, ctx)).resolves.toEqual({ enabled: true, url: 'https://second.example.com' })
  })
})