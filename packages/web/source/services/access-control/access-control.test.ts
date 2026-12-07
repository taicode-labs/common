import { describe, it, expect, vi, afterEach } from 'vitest'

import { AccessControl, createAccessKey } from './access-control.js'
import type { AccessDecision, AccessEffect } from './access-control.js'

type Item = [service: string, operationId: string, effect: AccessEffect]

function createSnapshot(items: Item[]): AccessDecision[] {
  return items.map(([service, operationId, effect]) => ({ service, operationId, effect }))
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe('createAccessKey', () => {
  it('用冒号拼接 service 和 operationId', () => {
    expect(createAccessKey('expense', 'queryDetail')).toBe('expense:queryDetail')
  })
})

describe('AccessControl', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('加载前', () => {
    it('不给出确定结论，区分「未知」与「拒绝」', async () => {
      const control = new AccessControl({ loader: async () => createSnapshot([]) })

      expect(control.inited).toBe(false)
      expect(control.size).toBe(0)
      expect(control.effect('expense', 'queryDetail')).toBeNull()
      expect(control.can('expense', 'queryDetail')).toBe(false)
      expect(control.allows('expense:queryDetail')).toBe(false)
      expect(control.canAnyInService('expense')).toBe(false)
    })
  })

  describe('加载后', () => {
    it('列表中的操作允许，未列出的操作默认拒绝', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([['expense', 'queryDetail', 'Allow']]),
      })

      await control.load()

      expect(control.inited).toBe(true)
      expect(control.size).toBe(1)
      expect(control.can('expense', 'queryDetail')).toBe(true)
      expect(control.effect('expense', 'queryDetail')).toBe('Allow')

      // 未出现在允许列表中的操作一律拒绝，与服务端「无命中即拒绝」一致
      expect(control.can('expense', 'createDetail')).toBe(false)
      expect(control.effect('expense', 'createDetail')).toBe('Deny')
      expect(control.isDenied('expense', 'createDetail')).toBe(true)
    })

    it('AllowWithApiKey 视为允许，但标记需要 API Key', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([['notice', 'sendNotice', 'AllowWithApiKey']]),
      })

      await control.load()

      expect(control.can('notice', 'sendNotice')).toBe(true)
      expect(control.needsApiKey('notice', 'sendNotice')).toBe(true)
      expect(control.isDenied('notice', 'sendNotice')).toBe(false)
    })

    it('Deny 不会被当作允许', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([['notice', 'sendNotice', 'Deny']]),
      })

      await control.load()

      expect(control.can('notice', 'sendNotice')).toBe(false)
    })

    it('canAnyInService 只看同一 service 前缀', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([
          ['notice', 'queryNotice', 'Allow'],
          ['expense', 'queryDetail', 'Deny'],
        ]),
      })

      await control.load()

      expect(control.canAnyInService('notice')).toBe(true)
      expect(control.canAnyInService('expense')).toBe(false)
      expect(control.canAnyInService('release')).toBe(false)
    })

    it('canAny 命中任意一项即为真', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([['notice', 'queryNotice', 'Allow']]),
      })

      await control.load()

      expect(control.canAny([
        { service: 'notice', operationId: 'createNotice' },
        { service: 'notice', operationId: 'queryNotice' },
      ])).toBe(true)
      expect(control.canAny([
        { service: 'notice', operationId: 'createNotice' },
      ])).toBe(false)
    })

    it('allows 统一处理单个键、结构化 key、all / any 组合', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([
          ['notice', 'queryNotice', 'Allow'],
          ['expense', 'queryDetail', 'AllowWithApiKey'],
        ]),
      })

      await control.load()

      expect(control.allows('notice:queryNotice')).toBe(true)
      expect(control.allows({ service: 'expense', operationId: 'queryDetail' })).toBe(true)
      expect(control.allows([
        'notice:queryNotice',
        { service: 'expense', operationId: 'queryDetail' },
      ])).toBe(true)
      expect(control.allows([
        'notice:queryNotice',
        'notice:createNotice',
      ])).toBe(false)
      expect(control.allows([
        'notice:createNotice',
        'expense:queryDetail',
      ], 'any')).toBe(true)
      expect(control.canAll([
        { service: 'notice', operationId: 'queryNotice' },
        { service: 'expense', operationId: 'queryDetail' },
      ])).toBe(true)
      expect(control.allows([], 'all')).toBe(true)
      expect(control.allows([], 'any')).toBe(false)
      expect(control.canAny([])).toBe(false)
    })
  })

  describe('缓存与并发', () => {
    it('有效期内的重复调用不会再次请求', async () => {
      const loader = vi.fn(async () => createSnapshot([['expense', 'queryDetail', 'Allow']]))
      const control = new AccessControl({ loader, ttlMs: 60_000 })

      await control.load()
      await control.load()

      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('超过有效期后重新请求', async () => {
      vi.useFakeTimers()

      const loader = vi.fn(async () => createSnapshot([['expense', 'queryDetail', 'Allow']]))
      const control = new AccessControl({ loader, ttlMs: 60_000 })

      await control.load()
      vi.advanceTimersByTime(60_001)
      await control.load()

      expect(loader).toHaveBeenCalledTimes(2)
    })

    it('force 为 true 时忽略有效期', async () => {
      const loader = vi.fn(async () => createSnapshot([['expense', 'queryDetail', 'Allow']]))
      const control = new AccessControl({ loader, ttlMs: 60_000 })

      await control.load()
      await control.refresh()

      expect(loader).toHaveBeenCalledTimes(2)
    })

    it('并发调用共享同一个在途请求', async () => {
      const deferred = createDeferred<AccessDecision[]>()
      const loader = vi.fn(() => deferred.promise)
      const control = new AccessControl({ loader })

      const first = control.load()
      const second = control.load()

      deferred.resolve(createSnapshot([['expense', 'queryDetail', 'Allow']]))
      await Promise.all([first, second])

      expect(loader).toHaveBeenCalledTimes(1)
      expect(control.can('expense', 'queryDetail')).toBe(true)
    })

    it('加载失败时保留已有快照，不让界面整片消失', async () => {
      let shouldFail = false
      const control = new AccessControl({
        loader: async () => {
          if (shouldFail) throw new Error('network down')
          return createSnapshot([['expense', 'queryDetail', 'Allow']])
        },
        ttlMs: 0,
      })

      await control.load()
      expect(control.can('expense', 'queryDetail')).toBe(true)

      shouldFail = true
      await control.load(true)

      expect(control.can('expense', 'queryDetail')).toBe(true)
      expect(control.loading).toBe(false)
    })
  })

  describe('reset', () => {
    it('清空快照并回到未加载状态', async () => {
      const control = new AccessControl({
        loader: async () => createSnapshot([['expense', 'queryDetail', 'Allow']]),
      })

      await control.load()
      control.reset()

      expect(control.inited).toBe(false)
      expect(control.size).toBe(0)
      expect(control.effect('expense', 'queryDetail')).toBeNull()
      expect(control.canAnyInService('expense')).toBe(false)
    })

    it('丢弃 reset 之前发起的在途响应', async () => {
      const deferred = createDeferred<AccessDecision[]>()
      const control = new AccessControl({ loader: () => deferred.promise })

      const pending = control.load()
      control.reset()
      deferred.resolve(createSnapshot([['expense', 'queryDetail', 'Allow']]))
      await pending

      // 迟到的响应属于上一个身份，不能写回
      expect(control.inited).toBe(false)
      expect(control.size).toBe(0)
    })

    it('reset 后新请求在途时，旧请求的收尾不会清掉新请求的 loading', async () => {
      const first = createDeferred<AccessDecision[]>()
      const second = createDeferred<AccessDecision[]>()
      let calls = 0
      const control = new AccessControl({
        loader: () => {
          calls += 1
          return calls === 1 ? first.promise : second.promise
        },
      })

      const oldLoad = control.load()
      control.reset()

      const newLoad = control.load()
      expect(control.loading).toBe(true)

      // 旧身份的响应迟到：既不能写回，也不能把新请求的 loading 关掉
      first.resolve(createSnapshot([['expense', 'queryDetail', 'Allow']]))
      await oldLoad
      expect(control.loading).toBe(true)
      expect(control.inited).toBe(false)

      second.resolve(createSnapshot([['expense', 'createDetail', 'Allow']]))
      await newLoad

      expect(control.loading).toBe(false)
      expect(control.inited).toBe(true)
      expect(control.can('expense', 'createDetail')).toBe(true)
      expect(control.can('expense', 'queryDetail')).toBe(false)
    })

    it('reset 后重新加载可以拿到新身份的权限', async () => {
      const items: Item[] = [['expense', 'queryDetail', 'Allow']]
      const control = new AccessControl({
        loader: async () => createSnapshot(items),
      })

      await control.load()
      expect(control.can('expense', 'queryDetail')).toBe(true)

      control.reset()
      items.splice(0, items.length, ['expense', 'createDetail', 'Allow'])
      await control.load()

      expect(control.can('expense', 'queryDetail')).toBe(false)
      expect(control.can('expense', 'createDetail')).toBe(true)
    })
  })
})
