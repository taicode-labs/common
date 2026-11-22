import { inspect } from 'node:util'

import { SystemError } from '@taicode/common-base'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_CONFIG_REFRESH_INTERVAL_MS,
  createConfigAccess,
  createConfigRefreshChannel,
  getConfigRefresh,
  provideConfig,
  readConfigKey,
  registerConfigRefresh,
  scheduleConfigRefresh,
} from './index.js'

interface DemoConfig {
  cors: { enabled: boolean; origins: string[] }
  createdAt: Date
  meta: Map<string, number>
}

function createAccess() {
  return createConfigAccess<DemoConfig>()
}

function provideDemo(access: ReturnType<typeof createAccess>, enabled: boolean, origins: string[]): void {
  provideConfig(access, { cors: { enabled, origins }, createdAt: new Date('2020-01-01'), meta: new Map() })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createConfigAccess', () => {
  it('未产出时 available=false，read() / view 访问都抛 CONFIG_UNAVAILABLE', () => {
    const access = createAccess()

    expect(access.available).toBe(false)
    expect(() => access.read()).toThrow(SystemError)
    expect(() => access.view.cors).toThrow(SystemError)
  })

  it('产出后可读，整体替换后旧引用（含解构）仍读到新值', () => {
    const access = createAccess()
    provideDemo(access, false, [])
    const { view } = access
    const { cors } = view

    expect(access.available).toBe(true)
    expect(cors.enabled).toBe(false)

    provideDemo(access, true, ['https://a.test'])
    expect(cors.enabled).toBe(true)
    expect(cors.origins[0]).toBe('https://a.test')
  })

  it('刷新后：根引用、解构出的子对象、数组都自动读到新值', () => {
    const access = createAccess()
    provideDemo(access, false, ['https://old.test'])

    const root = access.view
    const { cors } = root
    const origins = cors.origins

    provideDemo(access, true, ['https://new.test', 'https://b.test'])

    expect(root.cors.enabled).toBe(true)
    expect(cors.enabled).toBe(true)
    expect(cors.origins).toBe(origins)
    expect(origins[0]).toBe('https://new.test')
    expect(origins).toHaveLength(2)
    expect([...origins]).toEqual(['https://new.test', 'https://b.test'])
  })

  it('叶子值是读取时的快照：解构出的布尔/字符串不会随后续刷新变化', () => {
    const access = createAccess()
    provideDemo(access, false, ['https://old.test'])
    const { cors } = access.view
    const enabled = cors.enabled
    const firstOrigin = cors.origins[0]

    provideDemo(access, true, ['https://new.test'])

    expect(enabled).toBe(false)
    expect(firstOrigin).toBe('https://old.test')
    expect(cors.enabled).toBe(true)
    expect(cors.origins[0]).toBe('https://new.test')
  })

  it('同一路径恒回同一个代理', () => {
    const access = createAccess()
    provideDemo(access, true, [])

    expect(access.view.cors).toBe(access.view.cors)
    expect(access.view.cors.origins).toBe(access.view.cors.origins)
  })

  it('数组按当前值报告索引 / length / 迭代', () => {
    const access = createAccess()
    provideDemo(access, true, ['https://a.test', 'https://b.test'])

    expect(Array.isArray(access.view.cors.origins)).toBe(true)
    expect(access.view.cors.origins).toHaveLength(2)
    expect([...access.view.cors.origins]).toEqual(['https://a.test', 'https://b.test'])
  })

  it('`in` / Object.keys / JSON.stringify 看到当前那份的键', () => {
    const access = createAccess()
    provideDemo(access, true, ['https://a.test'])

    expect('cors' in access.view).toBe(true)
    expect(Object.keys(access.view).sort()).toEqual(['cors', 'createdAt', 'meta'])
    expect(JSON.parse(JSON.stringify(access.view))).toMatchObject({ cors: { enabled: true, origins: ['https://a.test'] } })
  })

  it('util.inspect 打出内容而不是 `{}`', () => {
    const access = createAccess()
    provideDemo(access, true, [])

    expect(inspect(access.view)).toContain('enabled')
  })

  it('非容器（Date / Map）按值透传', () => {
    const access = createAccess()
    provideConfig(access, { cors: { enabled: true, origins: [] }, createdAt: new Date('2021-05-06'), meta: new Map([['a', 1]]) })

    expect(access.view.createdAt).toBeInstanceOf(Date)
    expect(access.view.meta.get('a')).toBe(1)
  })

  it('写入与删除都会抛 TypeError', () => {
    const access = createAccess()
    provideDemo(access, true, [])
    const mutable = access.view as unknown as Record<string, unknown>

    expect(() => {
      mutable.extra = 1
    }).toThrow(TypeError)
    expect(() => {
      delete mutable.cors
    }).toThrow(TypeError)
  })

  it('provideConfig 只接受 createConfigAccess 的产物', () => {
    expect(() => provideConfig({} as never, undefined as never)).toThrow('[config] 非法写入')
  })
})

describe('readConfigKey', () => {
  it('按已知键取值，配置缺失时返回 undefined', () => {
    expect(readConfigKey({ server: { domain: '.demo.test' } }, 'server')).toEqual({ domain: '.demo.test' })
    expect(readConfigKey(undefined, 'server')).toBeUndefined()
  })
})

describe('createConfigRefreshChannel', () => {
  it('未 attach 时 refresh() 抛 CONFIG_UNAVAILABLE', async () => {
    const channel = createConfigRefreshChannel()

    await expect(channel.refresh()).rejects.toBeInstanceOf(SystemError)
  })

  it('单飞：重叠调用复用同一次重跑', async () => {
    let release!: () => void
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const channel = createConfigRefreshChannel()
    channel.attach(run)

    const first = channel.refresh()
    const second = channel.refresh()

    expect(run).toHaveBeenCalledTimes(1)
    expect(second).toBe(first)

    release()
    await first

    const third = channel.refresh()
    expect(run).toHaveBeenCalledTimes(2)
    release()
    await third
  })

  it('重跑失败原样抛给调用方，且不影响下一次重跑', async () => {
    const failure = new Error('boom')
    const run = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined)
    const channel = createConfigRefreshChannel()
    channel.attach(run)

    await expect(channel.refresh()).rejects.toBe(failure)
    await expect(channel.refresh()).resolves.toBeUndefined()
  })
})

describe('scheduleConfigRefresh', () => {
  it('按节拍重跑，stop 后停止', async () => {
    vi.useFakeTimers()
    const refresh = vi.fn(async () => undefined)
    const stop = scheduleConfigRefresh({ refresh, attach: () => undefined })

    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG_REFRESH_INTERVAL_MS)
    expect(refresh).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG_REFRESH_INTERVAL_MS * 2)
    expect(refresh).toHaveBeenCalledTimes(3)

    stop()
    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG_REFRESH_INTERVAL_MS * 2)
    expect(refresh).toHaveBeenCalledTimes(3)
  })
})

describe('刷新通道旁表', () => {
  it('未装配的实例抛 CONFIG_UNAVAILABLE，装配后取到同一通道', () => {
    const app = {}
    const channel = createConfigRefreshChannel()

    expect(() => getConfigRefresh(app)).toThrow('这个实例不是本框架装配出来的')
    registerConfigRefresh(app, channel)
    expect(getConfigRefresh(app)).toBe(channel)
  })
})
