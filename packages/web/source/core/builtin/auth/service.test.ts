import { describe, it, expect, vi, afterEach } from 'vitest'

import { AuthService, createAuthKey } from './service.js'
import type { AuthEffect, AuthSnapshot } from './service.js'

type Item = [service: string, operationId: string, effect: AuthEffect]

interface TestUser {
  readonly id: string
}

function createSnapshot(items: Item[], user: TestUser | null = { id: 'user-1' }): AuthSnapshot<TestUser> {
  return {
    user,
    permissions: items.map(([service, operationId, effect]) => ({ service, operationId, effect })),
  }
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

describe('createAuthKey', () => {
  it('用冒号拼接 service 和 operationId', () => {
    expect(createAuthKey('expense', 'queryDetail')).toBe('expense:queryDetail')
  })
})

describe('AuthService', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('加载前', () => {
    it('不给出确定结论，区分「未知」与「拒绝」', async () => {
      const auth = new AuthService({ loader: async () => createSnapshot([]) })

      expect(auth.ready).toBe(false)
      expect(auth.size).toBe(0)
      expect(auth.effect('expense', 'queryDetail')).toBeNull()
      expect(auth.can('expense', 'queryDetail')).toBe(false)
      expect(auth.allows('expense:queryDetail')).toBe(false)
      expect(auth.canAnyInService('expense')).toBe(false)
    })
  })

  describe('加载后', () => {
    it('列表中的操作允许，未列出的操作默认拒绝', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['expense', 'queryDetail', 'Allow']]),
      })

      await auth.load()

      expect(auth.ready).toBe(true)
      expect(auth.authenticated).toBe(true)
      expect(auth.user).toEqual({ id: 'user-1' })
      expect(auth.size).toBe(1)
      expect(auth.can('expense', 'queryDetail')).toBe(true)
      expect(auth.effect('expense', 'queryDetail')).toBe('Allow')

      // 未出现在允许列表中的操作一律拒绝，与服务端「无命中即拒绝」一致
      expect(auth.can('expense', 'createDetail')).toBe(false)
      expect(auth.effect('expense', 'createDetail')).toBe('Deny')
      expect(auth.isDenied('expense', 'createDetail')).toBe(true)
    })

    it('匿名结果同样算已就绪，登录态与用户保持一致', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([], null),
      })

      await auth.load()

      expect(auth.ready).toBe(true)
      expect(auth.authenticated).toBe(false)
      expect(auth.user).toBeNull()
    })

    it('AllowWithApiKey 视为允许，但标记需要 API Key', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['notice', 'sendNotice', 'AllowWithApiKey']]),
      })

      await auth.load()

      expect(auth.can('notice', 'sendNotice')).toBe(true)
      expect(auth.needsApiKey('notice', 'sendNotice')).toBe(true)
      expect(auth.isDenied('notice', 'sendNotice')).toBe(false)
    })

    it('Deny 不会被当作允许', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['notice', 'sendNotice', 'Deny']]),
      })

      await auth.load()

      expect(auth.can('notice', 'sendNotice')).toBe(false)
    })

    it('canAnyInService 只看同一 service 前缀', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([
          ['notice', 'queryNotice', 'Allow'],
          ['expense', 'queryDetail', 'Deny'],
        ]),
      })

      await auth.load()

      expect(auth.canAnyInService('notice')).toBe(true)
      expect(auth.canAnyInService('expense')).toBe(false)
      expect(auth.canAnyInService('release')).toBe(false)
    })

    it('canAny 命中任意一项即为真', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['notice', 'queryNotice', 'Allow']]),
      })

      await auth.load()

      expect(auth.canAny([
        { service: 'notice', operationId: 'createNotice' },
        { service: 'notice', operationId: 'queryNotice' },
      ])).toBe(true)
      expect(auth.canAny([
        { service: 'notice', operationId: 'createNotice' },
      ])).toBe(false)
    })

    it('allows 统一处理单个键、结构化 key、all / any 组合', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([
          ['notice', 'queryNotice', 'Allow'],
          ['expense', 'queryDetail', 'AllowWithApiKey'],
        ]),
      })

      await auth.load()

      expect(auth.allows('notice:queryNotice')).toBe(true)
      expect(auth.allows({ service: 'expense', operationId: 'queryDetail' })).toBe(true)
      expect(auth.allows([
        'notice:queryNotice',
        { service: 'expense', operationId: 'queryDetail' },
      ])).toBe(true)
      expect(auth.allows([
        'notice:queryNotice',
        'notice:createNotice',
      ])).toBe(false)
      expect(auth.allows([
        'notice:createNotice',
        'expense:queryDetail',
      ], 'any')).toBe(true)
      expect(auth.canAll([
        { service: 'notice', operationId: 'queryNotice' },
        { service: 'expense', operationId: 'queryDetail' },
      ])).toBe(true)
      expect(auth.allows([], 'all')).toBe(true)
      expect(auth.allows([], 'any')).toBe(false)
      expect(auth.canAny([])).toBe(false)
    })
  })

  describe('authorize', () => {
    it('公开请求直接放行，不加载快照', async () => {
      const loader = vi.fn(async () => createSnapshot([]))
      const auth = new AuthService({ loader })

      await expect(auth.authorize({})).resolves.toBe('allowed')
      await expect(auth.authorize({ requiresAuth: false, requirement: [] })).resolves.toBe('allowed')
      expect(loader).not.toHaveBeenCalled()
    })

    it('匿名请求返回 unauthenticated', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([], null),
      })

      await expect(auth.authorize({ requiresAuth: true })).resolves.toBe('unauthenticated')
    })

    it('已登录但缺少权限时返回 denied', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([
          ['notice', 'queryNotice', 'Allow'],
        ]),
      })

      await expect(auth.authorize({
        requiresAuth: true,
        requirement: 'notice:createNotice',
      })).resolves.toBe('denied')
      await expect(auth.authorize({
        requiresAuth: true,
        requirement: 'notice:queryNotice',
      })).resolves.toBe('allowed')
    })

    it('refresh 选项由 service 统一执行快照刷新', async () => {
      const loader = vi.fn(async () => createSnapshot([['notice', 'read', 'Allow']]))
      const auth = new AuthService({ loader })

      await auth.authorize({ requirement: 'notice:read' })
      await auth.authorize({ requirement: 'notice:read' }, { refresh: true })

      expect(loader).toHaveBeenCalledTimes(2)
    })
  })

  describe('缓存与并发', () => {
    it('有效期内的重复调用不会再次请求', async () => {
      const loader = vi.fn(async () => createSnapshot([['expense', 'queryDetail', 'Allow']]))
      const auth = new AuthService({ loader, ttlMs: 60_000 })

      await auth.load()
      await auth.load()

      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('超过有效期后重新请求', async () => {
      vi.useFakeTimers()

      const loader = vi.fn(async () => createSnapshot([['expense', 'queryDetail', 'Allow']]))
      const auth = new AuthService({ loader, ttlMs: 60_000 })

      await auth.load()
      vi.advanceTimersByTime(60_001)
      await auth.load()

      expect(loader).toHaveBeenCalledTimes(2)
    })

    it('force 为 true 时忽略有效期', async () => {
      const loader = vi.fn(async () => createSnapshot([['expense', 'queryDetail', 'Allow']]))
      const auth = new AuthService({ loader, ttlMs: 60_000 })

      await auth.load()
      await auth.refresh()

      expect(loader).toHaveBeenCalledTimes(2)
    })

    it('并发调用共享同一个在途请求', async () => {
      const deferred = createDeferred<AuthSnapshot<TestUser>>()
      const loader = vi.fn(() => deferred.promise)
      const auth = new AuthService({ loader })

      const first = auth.load()
      const second = auth.load()

      deferred.resolve(createSnapshot([['expense', 'queryDetail', 'Allow']]))
      await Promise.all([first, second])

      expect(loader).toHaveBeenCalledTimes(1)
      expect(auth.can('expense', 'queryDetail')).toBe(true)
    })

    it('加载失败时保留已有快照，不让界面整片消失', async () => {
      let shouldFail = false
      const auth = new AuthService({
        loader: async () => {
          if (shouldFail) throw new Error('network down')
          return createSnapshot([['expense', 'queryDetail', 'Allow']])
        },
        ttlMs: 0,
      })

      await auth.load()
      expect(auth.can('expense', 'queryDetail')).toBe(true)

      shouldFail = true
      await auth.load(true)

      expect(auth.can('expense', 'queryDetail')).toBe(true)
      expect(auth.loading).toBe(false)
    })
  })

  describe('reset', () => {
    it('清空快照并回到未加载状态', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['expense', 'queryDetail', 'Allow']]),
      })

      await auth.load()
      auth.reset()

      expect(auth.ready).toBe(false)
      expect(auth.authenticated).toBe(false)
      expect(auth.user).toBeNull()
      expect(auth.size).toBe(0)
      expect(auth.effect('expense', 'queryDetail')).toBeNull()
      expect(auth.canAnyInService('expense')).toBe(false)
    })

    it('丢弃 reset 之前发起的在途响应', async () => {
      const deferred = createDeferred<AuthSnapshot<TestUser>>()
      const auth = new AuthService({ loader: () => deferred.promise })

      const pending = auth.load()
      auth.reset()
      deferred.resolve(createSnapshot([['expense', 'queryDetail', 'Allow']]))
      await pending

      // 迟到的响应属于上一个身份，不能写回
      expect(auth.ready).toBe(false)
      expect(auth.size).toBe(0)
    })

    it('reset 后新请求在途时，旧请求的收尾不会清掉新请求的 loading', async () => {
      const first = createDeferred<AuthSnapshot<TestUser>>()
      const second = createDeferred<AuthSnapshot<TestUser>>()
      let calls = 0
      const auth = new AuthService({
        loader: () => {
          calls += 1
          return calls === 1 ? first.promise : second.promise
        },
      })

      const oldLoad = auth.load()
      auth.reset()

      const newLoad = auth.load()
      expect(auth.loading).toBe(true)

      // 旧身份的响应迟到：既不能写回，也不能把新请求的 loading 关掉
      first.resolve(createSnapshot([['expense', 'queryDetail', 'Allow']]))
      await oldLoad
      expect(auth.loading).toBe(true)
      expect(auth.ready).toBe(false)

      second.resolve(createSnapshot([['expense', 'createDetail', 'Allow']]))
      await newLoad

      expect(auth.loading).toBe(false)
      expect(auth.ready).toBe(true)
      expect(auth.can('expense', 'createDetail')).toBe(true)
      expect(auth.can('expense', 'queryDetail')).toBe(false)
    })

    it('reset 后重新加载可以拿到新身份的权限', async () => {
      const items: Item[] = [['expense', 'queryDetail', 'Allow']]
      const auth = new AuthService({
        loader: async () => createSnapshot(items),
      })

      await auth.load()
      expect(auth.can('expense', 'queryDetail')).toBe(true)

      auth.reset()
      items.splice(0, items.length, ['expense', 'createDetail', 'Allow'])
      await auth.load()

      expect(auth.can('expense', 'queryDetail')).toBe(false)
      expect(auth.can('expense', 'createDetail')).toBe(true)
    })
  })
})
