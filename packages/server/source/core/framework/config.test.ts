import { defineApp, start } from '@taicode/common-base/app'
import { describe, expect, it } from 'vitest'

import { readConfigKey } from '../runtime/config.js'
import { serverLayers } from '../runtime/layers.js'
import { createConfigModule } from './config.js'
import { createEnvModule } from './env.js'

function createEnv() {
  return createEnvModule({ ENV: 'test', API_PORT: '', LOG_LEVEL: 'silent', DATABASE_URL: '' })
}

/** 轮询等待：定时刷新是真实 `setInterval`，不要用假定时器（`unref()` 在假定时器上不可用） */
async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const startedAt = Date.now()
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('[test] waitFor 超时')
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function createLog() {
  const errors: unknown[] = []
  return {
    errors,
    log: {
      debug: () => undefined,
      error: (fields: unknown) => {
        errors.push(fields)
      },
    },
  }
}

describe('createConfigModule', () => {
  it('首次 load 后活视图可读，readConfigKey 读到同一个值', async () => {
    let loads = 0
    const env = createEnv()
    const config = createConfigModule({
      env,
      refreshIntervalMs: 0,
      load: async () => {
        loads += 1
        return { server: { url: 'https://example.test', cookieNames: ['token'] } }
      },
    })

    const handle = await start(defineApp(serverLayers, [config]))
    const view = handle.values.config as { server: { url: string; cookieNames: string[] } }

    try {
      expect(loads).toBe(1)
      expect(view.server.url).toBe('https://example.test')
      // 解构出来的子对象也仍然是按路径解析的代理
      const { server } = view
      expect(server.cookieNames).toEqual(['token'])
      expect(readConfigKey(view, 'server')).toMatchObject({ url: 'https://example.test' })
    } finally {
      await handle.dispose()
    }
  })

  it('定时刷新整体替换配置：旧引用读到新值（原子替换，无半份窗口）', async () => {
    let generation = 0
    const env = createEnv()
    const config = createConfigModule({
      env,
      refreshIntervalMs: 10,
      load: async () => {
        generation += 1
        return { generation }
      },
    })

    const handle = await start(defineApp(serverLayers, [config]))
    const view = handle.values.config as { generation: number }

    try {
      const before = view.generation
      expect(before).toBe(1)

      await waitFor(() => generation > before)
      expect(view.generation).toBe(generation)
    } finally {
      await handle.dispose()
    }
  })

  it('刷新失败 fail-open：保留上一份配置并记录 error', async () => {
    let calls = 0
    const { errors, log } = createLog()
    const env = createEnv()
    const config = createConfigModule({
      env,
      refreshIntervalMs: 10,
      load: async () => {
        calls += 1
        if (calls > 1) {
          throw new Error('config source unavailable')
        }
        return { server: { url: 'https://example.test' } }
      },
    })

    const handle = await start(defineApp(serverLayers, [config]), { log })
    const view = handle.values.config as { server: { url: string } }

    try {
      await waitFor(() => calls > 1)
      // 刷新失败了，但读到的是上一份完整配置
      expect(view.server.url).toBe('https://example.test')
      await waitFor(() => errors.length > 0)
    } finally {
      await handle.dispose()
    }
  })

  it('dispose 清掉定时器：之后不再触发 load', async () => {
    let loads = 0
    const env = createEnv()
    const config = createConfigModule({
      env,
      refreshIntervalMs: 10,
      load: async () => {
        loads += 1
        return { generation: loads }
      },
    })

    const app = defineApp(serverLayers, [config])
    const handle = await start(app)

    await waitFor(() => loads > 1)
    await handle.dispose()

    const afterDispose = loads
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(loads).toBe(afterDispose)
  })

  it('refreshIntervalMs <= 0 关闭自动刷新', async () => {
    let loads = 0
    const env = createEnv()
    const config = createConfigModule({
      env,
      refreshIntervalMs: 0,
      load: async () => {
        loads += 1
        return { generation: loads }
      },
    })

    const handle = await start(defineApp(serverLayers, [config]))

    try {
      await new Promise((resolve) => setTimeout(resolve, 60))
      expect(loads).toBe(1)
    } finally {
      await handle.dispose()
    }
  })

  it('首次 load 失败直接抛出（没有「上一份」可留）', async () => {
    const env = createEnv()
    const config = createConfigModule({
      env,
      refreshIntervalMs: 0,
      load: async () => {
        throw new Error('boot config unavailable')
      },
    })

    await expect(start(defineApp(serverLayers, [config]))).rejects.toThrow(/boot config unavailable/)
  })
})
