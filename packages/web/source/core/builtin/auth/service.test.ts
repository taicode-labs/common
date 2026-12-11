import { describe, it, expect, vi, afterEach } from 'vitest'

import { AuthService, createAuthKey } from './service.js'

import type { WebAuthEffect } from './index.js'
import type { AuthSnapshot } from './service.js'

type Item = [service: string, operationId: string, effect: WebAuthEffect]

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

describe('hasManagePermission', () => {
  async function prepare(items: Item[], manageService: string): Promise<AuthService<TestUser>> {
    const auth = new AuthService<TestUser>({
      loader: async () => createSnapshot(items),
      manageService,
    })
    await auth.load()
    return auth
  }

  it('只匹配指定服务下含独立 Any 段的 Allow 操作', async () => {
    const items: Item[] = [
      ['account', 'queryAnyUser', 'Allow'],
      ['notice', 'queryAnyUserEvent', 'Allow'],
      ['expense', 'queryAnyUserInvoice', 'Allow'],
    ]

    expect((await prepare(items, 'account')).hasManagePermission).toBe(true)
    expect((await prepare(items, 'notice')).hasManagePermission).toBe(true)
    expect((await prepare(items, 'expense')).hasManagePermission).toBe(true)
    expect((await prepare(items, 'release')).hasManagePermission).toBe(false)
  })

  it('不把普通单词、Self 操作、Deny 或 API Key 操作当作管理权限', async () => {
    const auth = await prepare([
      ['expense', 'queryAnything', 'Allow'],
      ['expense', 'querySelfUser', 'Allow'],
      ['expense', 'queryAnyUser', 'Deny'],
      ['expense', 'updateAnyUser', 'AllowWithApiKey'],
    ], 'expense')

    expect(auth.hasManagePermission).toBe(false)
  })

  it('未配置 manageService 时恒为 false', async () => {
    const noService = new AuthService<TestUser>({
      loader: async () => createSnapshot([['notice', 'queryAnyUserEvent', 'Allow']]),
    })
    await noService.load()
    expect(noService.hasManagePermission).toBe(false)
  })
})

describe('AuthService', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('加载前', () => {
    it('非 public 一律为 false，public 始终放行', async () => {
      const auth = new AuthService({ loader: async () => createSnapshot([]) })

      expect(auth.ready).toBe(false)
      expect(auth.allows('public')).toBe(true)
      expect(auth.allows('authenticated')).toBe(false)
      expect(auth.allows('expense:queryDetail')).toBe(false)
      await expect(auth.authorize('public')).resolves.toBe('allowed')
    })
  })

  describe('加载后', () => {
    it('列表中的 Allow 操作放行，未列出与 Deny 一律拒绝', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['expense', 'queryDetail', 'Allow']]),
      })

      await auth.load()

      expect(auth.ready).toBe(true)
      expect(auth.authenticated).toBe(true)
      expect(auth.user).toEqual({ id: 'user-1' })
      expect(auth.allows('expense:queryDetail')).toBe(true)
      expect(auth.allows('expense:createDetail')).toBe(false)
      expect(auth.allows('authenticated')).toBe(true)
    })

    it('匿名结果同样算已就绪，登录态与用户保持一致', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([], null),
      })

      await auth.load()

      expect(auth.ready).toBe(true)
      expect(auth.authenticated).toBe(false)
      expect(auth.user).toBeNull()
      expect(auth.allows('authenticated')).toBe(false)
    })

    it('AllowWithApiKey 不参与界面交互权限', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['notice', 'sendNotice', 'AllowWithApiKey']]),
      })

      await auth.load()

      expect(auth.allows('notice:sendNotice')).toBe(false)
    })

    it('Deny 不会被当作允许', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['notice', 'sendNotice', 'Deny']]),
      })

      await auth.load()

      expect(auth.allows('notice:sendNotice')).toBe(false)
    })

    it('allowsAny 按 service + operationId 精确匹配', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([
          ['account', 'queryAnyUser', 'Allow'],
          ['notice', 'queryOverview', 'Deny'],
        ]),
      })

      await auth.load()

      expect(auth.allowsAny(['account:queryAnyUser'])).toBe(true)
      expect(auth.allowsAny(['notice:queryAnyUser'])).toBe(false)
      expect(auth.allowsAny(['notice:queryOverview'])).toBe(false)
      expect(auth.allowsAny([])).toBe(false)
    })

    it('hasManagePermission 从当前快照聚合，reset 后清空', async () => {
      const auth = new AuthService<TestUser>({
        loader: async () => createSnapshot([['notice', 'queryAnyUserEvent', 'Allow']]),
        manageService: 'notice',
      })

      await auth.load()
      expect(auth.hasManagePermission).toBe(true)

      auth.reset()
      expect(auth.hasManagePermission).toBe(false)
    })

    it('数组表达式按 AND 组合，anyOf 按 OR 组合', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([
          ['notice', 'queryNotice', 'Allow'],
          ['expense', 'queryDetail', 'Allow'],
        ]),
      })

      await auth.load()

      expect(auth.allows(['notice:queryNotice', 'expense:queryDetail'])).toBe(true)
      expect(auth.allows(['notice:queryNotice', 'notice:createNotice'])).toBe(false)
      expect(auth.allows({ anyOf: ['notice:createNotice', 'expense:queryDetail'] })).toBe(true)
      expect(auth.allows({ anyOf: ['notice:createNotice', 'notice:deleteNotice'] })).toBe(false)
    })
  })

  describe('authorize', () => {
    it('public 直接放行，不加载快照', async () => {
      const loader = vi.fn(async () => createSnapshot([]))
      const auth = new AuthService({ loader })

      await expect(auth.authorize('public')).resolves.toBe('allowed')
      expect(loader).not.toHaveBeenCalled()
    })

    it('匿名请求返回 unauthenticated', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([], null),
      })

      await expect(auth.authorize('authenticated')).resolves.toBe('unauthenticated')
    })

    it('已登录但缺少权限时返回 denied', async () => {
      const auth = new AuthService({
        loader: async () => createSnapshot([['notice', 'queryNotice', 'Allow']]),
      })

      await expect(auth.authorize('notice:createNotice')).resolves.toBe('denied')
      await expect(auth.authorize('notice:queryNotice')).resolves.toBe('allowed')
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

    it('refresh 忽略有效期', async () => {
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
      expect(auth.allows('expense:queryDetail')).toBe(true)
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
      expect(auth.allows('expense:queryDetail')).toBe(true)

      shouldFail = true
      await auth.load(true)

      expect(auth.allows('expense:queryDetail')).toBe(true)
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
      expect(auth.allows('expense:queryDetail')).toBe(false)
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
      expect(auth.allows('expense:queryDetail')).toBe(false)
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
      expect(auth.allows('expense:createDetail')).toBe(true)
      expect(auth.allows('expense:queryDetail')).toBe(false)
    })

    it('reset 后重新加载可以拿到新身份的权限', async () => {
      const items: Item[] = [['expense', 'queryDetail', 'Allow']]
      const auth = new AuthService({
        loader: async () => createSnapshot(items),
      })

      await auth.load()
      expect(auth.allows('expense:queryDetail')).toBe(true)

      auth.reset()
      items.splice(0, items.length, ['expense', 'createDetail', 'Allow'])
      await auth.load()

      expect(auth.allows('expense:queryDetail')).toBe(false)
      expect(auth.allows('expense:createDetail')).toBe(true)
    })
  })
})
