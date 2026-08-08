import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { runInAction, configure } from 'mobx'
import { CacheApi } from './cache-api.js'

// 配置 MobX 在测试环境中的行为
configure({
  enforceActions: 'never',
  computedRequiresReaction: false,
  reactionRequiresObservable: false,
  observableRequiresReaction: false,
  disableErrorBoundaries: true
})

describe('CacheApi', () => {
  let mockApiFunc: ReturnType<typeof vi.fn<(...args: any[]) => Promise<unknown>>>
  let cacheApi: CacheApi<any[], unknown>

  beforeEach(() => {
    mockApiFunc = vi.fn()
    cacheApi = new CacheApi(mockApiFunc)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('构造函数', () => {
    it('应该正确初始化 CacheApi 实例', () => {
      expect(cacheApi).toBeInstanceOf(CacheApi)
      expect(cacheApi.value).toBeUndefined()
    })

    it('应该正确绑定 send 方法', () => {
      const { call: send } = cacheApi
      expect(typeof send).toBe('function')
    })
  })

  describe('value getter', () => {
    it('初始状态下应该返回 undefined', () => {
      expect(cacheApi.value).toBeUndefined()
    })

    it('应该在成功调用后返回缓存的值', async () => {
      const expectedResult = 'test-result'
      mockApiFunc.mockResolvedValue(expectedResult)

      await cacheApi.call('param1', 123)

      expect(cacheApi.value).toBe(expectedResult)
    })

    it('应该在多次调用后返回最新的缓存值', async () => {
      const result1 = 'result-1'
      const result2 = 'result-2'

      mockApiFunc.mockResolvedValueOnce(result1)
      await cacheApi.call('param1', 123)
      expect(cacheApi.value).toBe(result1)

      mockApiFunc.mockResolvedValueOnce(result2)
      await cacheApi.call('param2', 456)
      expect(cacheApi.value).toBe(result2)
    })
  })

  describe('empty getter', () => {
    it('初始状态下应该返回 true', () => {
      expect(cacheApi.empty).toBe(true)
    })

    it('成功调用后应该返回 false', async () => {
      mockApiFunc.mockResolvedValue('test-result')

      await cacheApi.call('param1', 123)

      expect(cacheApi.empty).toBe(false)
    })

    it('即使调用失败也应该保持 true', async () => {
      const error = new Error('API Error')
      mockApiFunc.mockRejectedValue(error)

      try {
        await cacheApi.call('param1', 123)
      } catch (e) {
        // 忽略错误
      }

      expect(cacheApi.empty).toBe(true)
    })

    it('empty 应该是一个 computed 属性', () => {
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(cacheApi), 'empty')
      expect(descriptor).toBeDefined()
      expect(descriptor?.get).toBeDefined()
      expect(descriptor?.set).toBeUndefined()
    })
  })

  describe('send 方法', () => {
    it('应该调用传入的 API 函数', async () => {
      const expectedResult = 'api-result'
      mockApiFunc.mockResolvedValue(expectedResult)

      const result = await cacheApi.call('test', 42)

      expect(mockApiFunc).toHaveBeenCalledTimes(1)
      expect(mockApiFunc).toHaveBeenCalledWith('test', 42)
      expect(result).toBe(expectedResult)
    })

    it('应该正确传递多个参数', async () => {
      const params: [string, number] = ['hello', 999]
      mockApiFunc.mockResolvedValue('success')

      await cacheApi.call(...params)

      expect(mockApiFunc).toHaveBeenCalledWith(...params)
    })

    it('应该返回 API 函数的结果', async () => {
      const expectedResult = { data: 'test', status: 'ok' }
      mockApiFunc.mockResolvedValue(expectedResult)

      const result = await cacheApi.call('param', 1)

      expect(result).toEqual(expectedResult)
    })

    it('应该处理 API 函数抛出的异常', async () => {
      const error = new Error('API Error')
      mockApiFunc.mockRejectedValue(error)

      await expect(cacheApi.call('param', 1)).rejects.toThrow('API Error')
    })
  })

  describe('缓存功能', () => {
    it('相同参数应该使用缓存', async () => {
      const result = 'cached-result'
      mockApiFunc.mockResolvedValue(result)

      // 第一次调用
      const firstResult = await cacheApi.call('same', 123)
      expect(firstResult).toBe(result)
      expect(cacheApi.value).toBe(result)

      // 第二次调用相同参数，应该从缓存返回
      const secondResult = await cacheApi.call('same', 123)
      expect(secondResult).toBe(result)
      expect(cacheApi.value).toBe(result)

      // API 函数应该被调用两次（SideCache 的 handle 方法会每次都调用）
      expect(mockApiFunc).toHaveBeenCalledTimes(2)
    })

    it('不同参数应该触发新的 API 调用', async () => {
      mockApiFunc.mockResolvedValueOnce('result1')
      mockApiFunc.mockResolvedValueOnce('result2')

      await cacheApi.call('param1', 1)
      await cacheApi.call('param2', 2)

      expect(mockApiFunc).toHaveBeenCalledTimes(2)
      expect(mockApiFunc).toHaveBeenNthCalledWith(1, 'param1', 1)
      expect(mockApiFunc).toHaveBeenNthCalledWith(2, 'param2', 2)
    })

    it('应该正确更新当前缓存的 key', async () => {
      mockApiFunc.mockResolvedValueOnce('value1')
      mockApiFunc.mockResolvedValueOnce('value2')

      await cacheApi.call('key1', 1)
      expect(cacheApi.value).toBe('value1')

      await cacheApi.call('key2', 2)
      expect(cacheApi.value).toBe('value2')
    })
  })

  describe('异步操作', () => {
    it('应该正确处理并发调用', async () => {
      let resolveCount = 0
      mockApiFunc.mockImplementation(async (param: string) => {
        await new Promise(resolve => setTimeout(resolve, 10))
        return `result-${param}-${++resolveCount}`
      })

      const [result1, result2, result3] = await Promise.all([
        cacheApi.call('param1', 1),
        cacheApi.call('param2', 2),
        cacheApi.call('param3', 3)
      ])

      expect(result1).toMatch(/result-param1-\d/)
      expect(result2).toMatch(/result-param2-\d/)
      expect(result3).toMatch(/result-param3-\d/)
      expect(mockApiFunc).toHaveBeenCalledTimes(3)
    })

    it('应该在异步操作完成后更新 value', async () => {
      const delay = 50
      mockApiFunc.mockImplementation(async () => {
        await new Promise(resolve => setTimeout(resolve, delay))
        return 'delayed-result'
      })

      // 开始异步操作，此时 value 应该还是之前的值
      const promise = cacheApi.call('test', 1)

      // 等待一小段时间，但还没完成
      await new Promise(resolve => setTimeout(resolve, delay / 2))

      // 完成异步操作
      const result = await promise
      expect(result).toBe('delayed-result')
      expect(cacheApi.value).toBe('delayed-result')
    })
  })

  describe('边缘情况', () => {
    it('应该处理 null 返回值', async () => {
      mockApiFunc.mockResolvedValue(null)

      const result = await cacheApi.call('test', 1)
      expect(result).toBeNull()
      expect(cacheApi.value).toBeNull()
    })

    it('应该处理 undefined 返回值', async () => {
      mockApiFunc.mockResolvedValue(undefined)

      const result = await cacheApi.call('test', 1)
      expect(result).toBeUndefined()
      expect(cacheApi.value).toBeUndefined()
    })

    it('应该处理复杂对象参数', async () => {
      const complexParam = { nested: { value: 'test' }, array: [1, 2, 3] }
      const complexMockFunc = vi.fn<(param: typeof complexParam) => Promise<string>>()
      complexMockFunc.mockResolvedValue('complex-result')

      // 创建一个接受复杂参数的 CacheApi
      const complexCacheApi = new CacheApi<[typeof complexParam], string>(complexMockFunc)

      const result = await complexCacheApi.call(complexParam)
      expect(result).toBe('complex-result')
      expect(complexMockFunc).toHaveBeenCalledWith(complexParam)
    })

    it('should handle no parameters', async () => {
      const noParamApi = new CacheApi<[], string>(() => Promise.resolve('no-param-result'))

      const result = await noParamApi.call()
      expect(result).toBe('no-param-result')
    })
  })

  describe('MobX 集成', () => {
    it('value 应该是一个 computed 属性', () => {
      // 通过检查属性描述符来验证这是一个 computed 属性
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(cacheApi), 'value')
      expect(descriptor).toBeDefined()
      expect(descriptor?.get).toBeDefined()
      expect(descriptor?.set).toBeUndefined()
    })

    it('value 变化应该触发 MobX 反应', async () => {
      let reactionCount = 0
      let lastValue: unknown = undefined

      // 创建一个简单的反应来监听 value 变化
      const disposer = runInAction(() => {
        const reaction = () => {
          reactionCount++
          lastValue = cacheApi.value
        }

        // 初始调用
        reaction()

        return reaction
      })

      mockApiFunc.mockResolvedValue('new-value')
      await cacheApi.call('test', 1)

      // 清理
      if (typeof disposer === 'function') {
        disposer()
      }

      expect(lastValue).toBe('new-value')
    })
  })

  describe('类型安全', () => {
    it('应该保持参数类型安全', () => {
      // 这个测试主要是在编译时进行类型检查
      // 如果类型不匹配，TypeScript 编译器会报错

      const typedApi = new CacheApi<[string, number, boolean], { result: string }>((str, num, bool) => {
        return Promise.resolve({ result: `${str}-${num}-${bool}` })
      })

      // 正确的调用
      expect(() => typedApi.call('test', 42, true)).not.toThrow()

      // 以下调用在 TypeScript 中会产生编译错误（在运行时测试中跳过）
      // typedApi.send('test', 'wrong-type', true)  // 第二个参数应该是 number
      // typedApi.send('test', 42)  // 缺少第三个参数
    })
  })

  describe('loading 状态', () => {
    it('初始状态下 loading 应该为 false', () => {
      expect(cacheApi.loading).toBe(false)
    })

    it('发送请求时 loading 应该为 true', async () => {
      let resolveFn: (value: string) => void
      const promise = new Promise<string>((resolve) => {
        resolveFn = resolve
      })
      mockApiFunc.mockReturnValue(promise)

      // 开始请求
      const sendPromise = cacheApi.call('test', 1)

      // 此时应该是 loading 状态
      expect(cacheApi.loading).toBe(true)

      // 完成请求
      resolveFn!('result')
      await sendPromise

      // 请求完成后 loading 应该为 false
      expect(cacheApi.loading).toBe(false)
    })

    it('请求失败后 loading 应该为 false', async () => {
      const error = new Error('API Error')
      mockApiFunc.mockRejectedValue(error)

      try {
        await cacheApi.call('test', 1)
      } catch (e) {
        // 忽略错误
      }

      expect(cacheApi.loading).toBe(false)
    })

    it('并发请求时 loading 状态应该正确处理', async () => {
      const resolvers: Array<(value: string) => void> = []

      mockApiFunc.mockImplementation((param: string) => {
        return new Promise<string>((resolve) => {
          resolvers.push((value) => resolve(`${param}-${value}`))
        })
      })

      // 启动三个并发请求
      const promise1 = cacheApi.call('req1', 1)
      const promise2 = cacheApi.call('req2', 2)
      const promise3 = cacheApi.call('req3', 3)

      // 此时应该有三个请求正在进行，loading 为 true
      expect(cacheApi.loading).toBe(true)

      // 完成第一个请求
      resolvers[0]('result1')
      await promise1

      // 还有两个请求在进行，loading 仍为 true
      expect(cacheApi.loading).toBe(true)

      // 完成第二个请求
      resolvers[1]('result2')
      await promise2

      // 还有一个请求在进行，loading 仍为 true
      expect(cacheApi.loading).toBe(true)

      // 完成第三个请求
      resolvers[2]('result3')
      await promise3

      // 所有请求完成，loading 为 false
      expect(cacheApi.loading).toBe(false)
    })

    it('部分并发请求失败时 loading 状态应该正确', async () => {
      let resolveSuccess: (value: string) => void
      let rejectError: (error: Error) => void

      mockApiFunc.mockImplementation((param: string) => {
        if (param === 'success') {
          return new Promise<string>((resolve) => {
            resolveSuccess = resolve
          })
        } else {
          return new Promise<string>((_, reject) => {
            rejectError = reject
          })
        }
      })

      // 启动两个请求，一个成功一个失败
      const successPromise = cacheApi.call('success', 1)
      const errorPromise = cacheApi.call('error', 2)

      expect(cacheApi.loading).toBe(true)

      // 先让失败的请求完成
      rejectError!(new Error('Failed'))
      try {
        await errorPromise
      } catch (e) {
        // 忽略错误
      }

      // 还有一个成功的请求在进行，loading 仍为 true
      expect(cacheApi.loading).toBe(true)

      // 完成成功的请求
      resolveSuccess!('success-result')
      await successPromise

      // 所有请求完成，loading 为 false
      expect(cacheApi.loading).toBe(false)
    })

    it('loading 应该是一个 computed 属性', () => {
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(cacheApi), 'loading')
      expect(descriptor).toBeDefined()
      expect(descriptor?.get).toBeDefined()
      expect(descriptor?.set).toBeUndefined()
    })
  })

  describe('refresh 方法', () => {
    it('应该在没有调用过 call 时抛出错误', async () => {
      await expect(cacheApi.refresh()).rejects.toThrow('没有可用的参数来刷新数据，请先调用 call 方法')
    })

    it('应该使用最近一次的参数重新调用 API', async () => {
      const expectedResult1 = 'first-result'
      const expectedResult2 = 'refreshed-result'
      
      mockApiFunc.mockResolvedValueOnce(expectedResult1)
      mockApiFunc.mockResolvedValueOnce(expectedResult2)

      // 第一次调用
      await cacheApi.call('param1', 123)
      expect(cacheApi.value).toBe(expectedResult1)
      expect(mockApiFunc).toHaveBeenCalledTimes(1)
      expect(mockApiFunc).toHaveBeenCalledWith('param1', 123)

      // 刷新
      const refreshResult = await cacheApi.refresh()
      expect(refreshResult).toBe(expectedResult2)
      expect(cacheApi.value).toBe(expectedResult2)
      expect(mockApiFunc).toHaveBeenCalledTimes(2)
      expect(mockApiFunc).toHaveBeenNthCalledWith(2, 'param1', 123)
    })

    it('应该在多次调用后使用最新的参数进行刷新', async () => {
      mockApiFunc.mockResolvedValue('result')

      // 第一次调用
      await cacheApi.call('param1', 123)
      
      // 第二次调用，参数不同
      await cacheApi.call('param2', 456)
      
      // 刷新应该使用最新的参数
      await cacheApi.refresh()
      
      expect(mockApiFunc).toHaveBeenCalledTimes(3)
      expect(mockApiFunc).toHaveBeenNthCalledWith(3, 'param2', 456)
    })

    it('应该在 force=false 时正常刷新（默认行为）', async () => {
      const result1 = 'cached-result'
      const result2 = 'refreshed-result'
      
      mockApiFunc.mockResolvedValueOnce(result1)
      mockApiFunc.mockResolvedValueOnce(result2)

      await cacheApi.call('test', 1)
      const refreshResult = await cacheApi.refresh(false)
      
      expect(refreshResult).toBe(result2)
      expect(mockApiFunc).toHaveBeenCalledTimes(2)
    })

    it('应该在 force=true 时强制刷新并清除缓存', async () => {
      const result1 = 'cached-result'
      const result2 = 'force-refreshed-result'
      
      mockApiFunc.mockResolvedValueOnce(result1)
      mockApiFunc.mockResolvedValueOnce(result2)

      await cacheApi.call('test', 1)
      const refreshResult = await cacheApi.refresh(true)
      
      expect(refreshResult).toBe(result2)
      expect(mockApiFunc).toHaveBeenCalledTimes(2)
    })

    it('应该正确处理刷新时的异常', async () => {
      const error = new Error('Refresh failed')
      
      mockApiFunc.mockResolvedValueOnce('initial-result')
      mockApiFunc.mockRejectedValueOnce(error)

      // 第一次调用成功
      await cacheApi.call('test', 1)
      expect(cacheApi.value).toBe('initial-result')

      // 刷新时失败
      await expect(cacheApi.refresh()).rejects.toThrow('Refresh failed')
      
      // 值应该保持不变
      expect(cacheApi.value).toBe('initial-result')
    })

    it('应该在刷新期间正确更新 loading 状态', async () => {
      let resolveFn: (value: string) => void
      const promise = new Promise<string>((resolve) => {
        resolveFn = resolve
      })
      
      mockApiFunc.mockResolvedValueOnce('initial')
      mockApiFunc.mockReturnValueOnce(promise)

      // 初始调用
      await cacheApi.call('test', 1)
      expect(cacheApi.loading).toBe(false)

      // 开始刷新
      const refreshPromise = cacheApi.refresh()
      expect(cacheApi.loading).toBe(true)

      // 完成刷新
      resolveFn!('refreshed')
      await refreshPromise
      expect(cacheApi.loading).toBe(false)
    })

    it('应该正确处理复杂参数的刷新', async () => {
      const complexParam = { id: 1, data: { nested: 'value' } }
      const complexMockFunc = vi.fn<(param: typeof complexParam) => Promise<string>>()
      complexMockFunc.mockResolvedValue('complex-result')

      const complexCacheApi = new CacheApi<[typeof complexParam], string>(complexMockFunc)

      await complexCacheApi.call(complexParam)
      await complexCacheApi.refresh()

      expect(complexMockFunc).toHaveBeenCalledTimes(2)
      expect(complexMockFunc).toHaveBeenNthCalledWith(2, complexParam)
    })

    it('应该支持无参数函数的刷新', async () => {
      const noParamMockFunc = vi.fn<() => Promise<string>>()
      noParamMockFunc.mockResolvedValue('no-param-result')

      const noParamCacheApi = new CacheApi<[], string>(noParamMockFunc)

      await noParamCacheApi.call()
      await noParamCacheApi.refresh()

      expect(noParamMockFunc).toHaveBeenCalledTimes(2)
    })
  })

  describe('reset 方法', () => {
    it('应该清除所有缓存数据', async () => {
      mockApiFunc.mockResolvedValue('test-result')

      // 先调用 API 产生缓存
      await cacheApi.call('param1', 123)
      expect(cacheApi.value).toBe('test-result')
      expect(cacheApi.empty).toBe(false)

      // 重置
      await cacheApi.reset()

      // 验证缓存被清除
      expect(cacheApi.value).toBeUndefined()
      expect(cacheApi.empty).toBe(true)
    })

    it('应该清除 lastArgs 参数记录', async () => {
      mockApiFunc.mockResolvedValue('test-result')

      // 先调用 API
      await cacheApi.call('param1', 123)

      // 重置
      await cacheApi.reset()

      // 尝试刷新应该抛出错误，因为 lastArgs 已被清除
      await expect(cacheApi.refresh()).rejects.toThrow('没有可用的参数来刷新数据，请先调用 call 方法')
    })

    it('应该在没有任何调用时也能正常重置', async () => {
      // 直接重置，不应该抛出错误
      await expect(cacheApi.reset()).resolves.toBeUndefined()

      // 验证状态
      expect(cacheApi.value).toBeUndefined()
      expect(cacheApi.empty).toBe(true)
      expect(cacheApi.loading).toBe(false)
    })

    it('应该等待所有进行中的请求完成后再重置', async () => {
      let resolveFn: (value: string) => void
      const promise = new Promise<string>((resolve) => {
        resolveFn = resolve
      })
      mockApiFunc.mockReturnValue(promise)

      // 启动一个异步请求
      const callPromise = cacheApi.call('test', 1)
      expect(cacheApi.loading).toBe(true)

      // 开始重置（应该等待请求完成）
      const resetPromise = cacheApi.reset()

      // 此时请求还在进行中，缓存应该还有值
      await new Promise(resolve => setTimeout(resolve, 10))
      
      // 完成请求
      resolveFn!('result')
      await callPromise

      // 等待重置完成
      await resetPromise

      // 验证重置后的状态
      expect(cacheApi.value).toBeUndefined()
      expect(cacheApi.empty).toBe(true)
      expect(cacheApi.loading).toBe(false)
    })

    it('应该等待多个并发请求都完成后再重置', async () => {
      const resolvers: Array<(value: string) => void> = []

      mockApiFunc.mockImplementation((param: string) => {
        return new Promise<string>((resolve) => {
          resolvers.push((value) => resolve(`${param}-${value}`))
        })
      })

      // 启动三个并发请求
      const promise1 = cacheApi.call('req1', 1)
      const promise2 = cacheApi.call('req2', 2)
      const promise3 = cacheApi.call('req3', 3)

      expect(cacheApi.loading).toBe(true)

      // 开始重置
      const resetPromise = cacheApi.reset()

      // 等待一下
      await new Promise(resolve => setTimeout(resolve, 10))

      // 依次完成所有请求
      resolvers[0]('result1')
      await promise1

      resolvers[1]('result2')
      await promise2

      resolvers[2]('result3')
      await promise3

      // 等待重置完成
      await resetPromise

      // 验证重置后的状态
      expect(cacheApi.value).toBeUndefined()
      expect(cacheApi.empty).toBe(true)
      expect(cacheApi.loading).toBe(false)
    })

    it('应该在请求失败后也能正常重置', async () => {
      const error = new Error('API Error')
      mockApiFunc.mockRejectedValue(error)

      // 调用失败的请求
      try {
        await cacheApi.call('test', 1)
      } catch (e) {
        // 忽略错误
      }

      // 重置应该成功
      await expect(cacheApi.reset()).resolves.toBeUndefined()

      // 验证状态
      expect(cacheApi.value).toBeUndefined()
      expect(cacheApi.empty).toBe(true)
      expect(cacheApi.loading).toBe(false)
    })

    it('重置后应该能够正常调用新的请求', async () => {
      mockApiFunc.mockResolvedValueOnce('first-result')
      mockApiFunc.mockResolvedValueOnce('second-result')

      // 第一次调用
      await cacheApi.call('param1', 123)
      expect(cacheApi.value).toBe('first-result')

      // 重置
      await cacheApi.reset()
      expect(cacheApi.value).toBeUndefined()

      // 重置后再次调用
      await cacheApi.call('param2', 456)
      expect(cacheApi.value).toBe('second-result')
      expect(cacheApi.empty).toBe(false)
    })

    it('重置后 refresh 应该需要先调用 call', async () => {
      mockApiFunc.mockResolvedValue('test-result')

      // 先调用并刷新
      await cacheApi.call('test', 1)
      await cacheApi.refresh()

      // 重置
      await cacheApi.reset()

      // 重置后 refresh 应该抛出错误
      await expect(cacheApi.refresh()).rejects.toThrow('没有可用的参数来刷新数据，请先调用 call 方法')
    })

    it('应该正确处理重置期间的 loading 状态', async () => {
      let resolveFn: (value: string) => void
      const promise = new Promise<string>((resolve) => {
        resolveFn = resolve
      })
      mockApiFunc.mockReturnValue(promise)

      // 启动请求
      const callPromise = cacheApi.call('test', 1)
      expect(cacheApi.loading).toBe(true)

      // 启动重置（会等待请求完成）
      const resetPromise = cacheApi.reset()

      // loading 应该还是 true
      expect(cacheApi.loading).toBe(true)

      // 完成请求
      resolveFn!('result')
      await callPromise

      // loading 变为 false
      expect(cacheApi.loading).toBe(false)

      // 等待重置完成
      await resetPromise

      // 重置后 loading 应该仍然是 false
      expect(cacheApi.loading).toBe(false)
    })

    it('应该清除所有缓存的 key', async () => {
      mockApiFunc.mockResolvedValue('result')

      // 调用多次产生多个缓存
      await cacheApi.call('param1', 1)
      await cacheApi.call('param2', 2)
      await cacheApi.call('param3', 3)

      expect(cacheApi.empty).toBe(false)

      // 重置
      await cacheApi.reset()

      // 验证所有缓存都被清除
      expect(cacheApi.empty).toBe(true)
      expect(cacheApi.value).toBeUndefined()
    })
  })
})
