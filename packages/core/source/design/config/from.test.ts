import { describe, expect, it, vi } from 'vitest'

import { defineConfig, getModuleDefinition } from '../unit/define.js'

import type { ConfigUnit } from '../unit/define.js'

const silentLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
}

interface DemoConfig {
  enabled: boolean
  url: string | null
}

function createContext() {
  return { log: silentLogger, env: {}, stores: {} }
}

/** 直接跑单元定义里的 `create`：与装配器调用的是同一个函数 */
async function loadOnce(unit: ConfigUnit, ctx: unknown): Promise<unknown> {
  return getModuleDefinition(unit).create(ctx)
}

describe('defineConfig.from', () => {
  it('产出普通 config 单元（name / kind 与外层机制一致）', () => {
    const unit = defineConfig.from({ name: 'demo', loader: async () => null })

    expect(unit.kind).toBe('config')
    expect(unit.name).toBe('demo')
  })

  it('loader 的返回值原样成为配置值（含 null）', async () => {
    const config: DemoConfig = { enabled: true, url: null }
    const unit = defineConfig.from({ name: 'demo', loader: async () => config })

    await expect(loadOnce(unit, createContext())).resolves.toBe(config)

    const nullable = defineConfig.from({ name: 'nullable', loader: async () => null })
    await expect(loadOnce(nullable, createContext())).resolves.toBeNull()
  })

  it('loader 收到本单元可用的 ctx（log / env / stores）', async () => {
    const loader = vi.fn(async () => ({ enabled: false, url: null }))
    const unit = defineConfig.from({ name: 'demo', loader })
    const ctx = createContext()

    await loadOnce(unit, ctx)

    expect(loader).toHaveBeenCalledWith(ctx)
  })

  it('每次刷新都会重新执行 loader（读到数据源的当前状态）', async () => {
    const source: { value: DemoConfig } = { value: { enabled: true, url: 'https://first.example.com' } }
    const unit = defineConfig.from({ name: 'demo', loader: async () => source.value })
    const ctx = createContext()

    await expect(loadOnce(unit, ctx)).resolves.toEqual({ enabled: true, url: 'https://first.example.com' })

    source.value = { enabled: true, url: 'https://second.example.com' }
    await expect(loadOnce(unit, ctx)).resolves.toEqual({ enabled: true, url: 'https://second.example.com' })
  })

  it('loader 抛错时原样抛给调用方（失败策略由入口决定，框架不吞）', async () => {
    const unit = defineConfig.from({
      name: 'demo',
      loader: async () => {
        throw new Error('database unavailable')
      },
    })

    await expect(loadOnce(unit, createContext())).rejects.toThrow('database unavailable')
  })
})
