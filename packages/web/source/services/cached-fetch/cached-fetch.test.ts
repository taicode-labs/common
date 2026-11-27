import { describe, it, expect, vi, afterEach } from 'vitest'

import { CachedFetchService } from './index.js'

type Params = { readonly id: string }

class Probe extends CachedFetchService<string, Params> {
  readonly calls: string[] = []

  constructor(private readonly resolver: (params: Params) => Promise<string>) {
    super()
  }

  protected fetch(params: Params): Promise<string> {
    this.calls.push(params.id)
    return this.resolver(params)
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

describe('CachedFetchService', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('有效期内的相同 key 直接命中缓存', async () => {
    const loader = vi.fn(async () => 'value')
    const probe = new Probe(loader)

    expect(await probe.query({ id: 'a' })).toBe('value')
    expect(await probe.query({ id: 'a' })).toBe('value')

    expect(loader).toHaveBeenCalledTimes(1)
    expect(probe.data).toBe('value')
    expect(probe.loading).toBe(false)
  })

  it('超过 TTL 后同 key 重新请求', async () => {
    vi.useFakeTimers()
    const loader = vi.fn(async () => 'value')
    const probe = new Probe(loader)

    await probe.query({ id: 'a' })
    vi.advanceTimersByTime(5_001)
    await probe.query({ id: 'a' })

    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('相同 key 的在途请求只发一次，两个调用拿到同一结果', async () => {
    const deferred = createDeferred<string>()
    const loader = vi.fn(() => deferred.promise)
    const probe = new Probe(loader)

    const first = probe.query({ id: 'a' })
    const second = probe.query({ id: 'a' })
    expect(probe.loading).toBe(true)

    deferred.resolve('value')

    expect(await first).toBe('value')
    expect(await second).toBe('value')
    expect(loader).toHaveBeenCalledTimes(1)
    expect(probe.data).toBe('value')
  })

  it('切换 key 后，旧请求的迟到结果只进缓存，不覆盖新状态', async () => {
    const slow = createDeferred<string>()
    const fast = createDeferred<string>()
    const probe = new Probe(({ id }) => (id === 'slow' ? slow.promise : fast.promise))

    const first = probe.query({ id: 'slow' })
    const second = probe.query({ id: 'fast' })
    expect(probe.loading).toBe(true)

    fast.resolve('fast-data')
    await second
    expect(probe.data).toBe('fast-data')
    expect(probe.loading).toBe(false)

    slow.resolve('slow-data')
    await first

    // 旧请求的收尾既不能改 data，也不能把新请求的 loading 重新点亮
    expect(probe.data).toBe('fast-data')
    expect(probe.loading).toBe(false)
  })

  it('请求失败时清掉 loading，错误交给调用方', async () => {
    const probe = new Probe(async () => {
      throw new Error('boom')
    })

    await expect(probe.query({ id: 'a' })).rejects.toThrow('boom')

    expect(probe.loading).toBe(false)
    expect(probe.data).toBeUndefined()
  })

  it('失败不会写缓存：恢复后同 key 会重新请求', async () => {
    let shouldFail = true
    const loader = vi.fn(async () => {
      if (shouldFail) throw new Error('boom')
      return 'value'
    })
    const probe = new Probe(loader)

    await expect(probe.query({ id: 'a' })).rejects.toThrow('boom')
    shouldFail = false

    expect(await probe.query({ id: 'a' })).toBe('value')
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('clearCache 之后同 key 重新请求', async () => {
    const loader = vi.fn(async () => 'value')
    const probe = new Probe(loader)

    await probe.query({ id: 'a' })
    probe.clearCache()
    await probe.query({ id: 'a' })

    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('切回有效期内的旧 key 直接命中缓存', async () => {
    const loader = vi.fn(async ({ id }: Params) => `${id}-data`)
    const probe = new Probe(loader)

    await probe.query({ id: 'a' })
    await probe.query({ id: 'b' })
    expect(await probe.query({ id: 'a' })).toBe('a-data')

    expect(loader).toHaveBeenCalledTimes(2)
    expect(probe.data).toBe('a-data')
  })

  it('切走再切回时，同一个 key 的在途请求仍然只发一次', async () => {
    const slow = createDeferred<string>()
    const fast = createDeferred<string>()
    const loader = vi.fn(({ id }: Params) => (id === 'a' ? slow.promise : fast.promise))
    const probe = new Probe(loader)

    const first = probe.query({ id: 'a' })
    const second = probe.query({ id: 'b' })
    const back = probe.query({ id: 'a' })

    fast.resolve('b-data')
    await second
    slow.resolve('a-data')

    expect(await first).toBe('a-data')
    expect(await back).toBe('a-data')
    expect(loader).toHaveBeenCalledTimes(2)
    expect(probe.data).toBe('a-data')
  })

  it('命中缓存不会让另一个 key 的在途请求覆盖可见数据', async () => {
    const slow = createDeferred<string>()
    const probe = new Probe(({ id }) => (id === 'a' ? Promise.resolve('a-data') : slow.promise))

    await probe.query({ id: 'a' })
    const pending = probe.query({ id: 'b' })
    expect(await probe.query({ id: 'a' })).toBe('a-data')

    slow.resolve('b-data')
    await pending

    expect(probe.data).toBe('a-data')
    expect(probe.loading).toBe(false)
  })
})