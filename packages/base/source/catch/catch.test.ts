import { describe, it, expect, vi } from 'vitest'
import { catchIt } from './catch'

describe('catchIt', () => {
  describe('处理 Promise', () => {
    it('应该正确处理成功的 Promise', async () => {
      const successValue = 'success'
      const promise = Promise.resolve(successValue)
      
      const [result, error] = await catchIt(promise)
      
      expect(result).toBe(successValue)
      expect(error).toBeUndefined()
    })

    it('应该正确处理失败的 Promise', async () => {
      const errorValue = new Error('test error')
      const promise = Promise.reject(errorValue)
      
      const [result, error] = await catchIt(promise)
      
      expect(result).toBeUndefined()
      expect(error).toBe(errorValue)
    })

    it('应该正确处理返回不同数据类型的 Promise', async () => {
      // 数字类型
      const [numberResult, numberError] = await catchIt(Promise.resolve(42))
      expect(numberResult).toBe(42)
      expect(numberError).toBeUndefined()

      // 对象类型
      const obj = { key: 'value' }
      const [objectResult, objectError] = await catchIt(Promise.resolve(obj))
      expect(objectResult).toBe(obj)
      expect(objectError).toBeUndefined()

      // 数组类型
      const arr = [1, 2, 3]
      const [arrayResult, arrayError] = await catchIt(Promise.resolve(arr))
      expect(arrayResult).toBe(arr)
      expect(arrayError).toBeUndefined()

      // null 和 undefined
      const [nullResult, nullError] = await catchIt(Promise.resolve(null))
      expect(nullResult).toBeNull()
      expect(nullError).toBeUndefined()

      const [undefinedResult, undefinedError] = await catchIt(Promise.resolve(undefined))
      expect(undefinedResult).toBeUndefined()
      expect(undefinedError).toBeUndefined()
    })

    it('应该正确处理不同类型的错误', async () => {
      // Error 对象
      const error = new Error('test error')
      const [, caughtError1] = await catchIt(Promise.reject(error))
      expect(caughtError1).toBe(error)

      // 字符串错误
      const [, caughtError2] = await catchIt(Promise.reject('string error'))
      expect(caughtError2).toBe('string error')

      // 数字错误
      const [, caughtError3] = await catchIt(Promise.reject(404))
      expect(caughtError3).toBe(404)

      // 对象错误
      const objError = { code: 500, message: 'server error' }
      const [, caughtError4] = await catchIt(Promise.reject(objError))
      expect(caughtError4).toBe(objError)
    })
  })

  describe('处理同步函数', () => {
    it('应该正确处理返回值的同步函数', async () => {
      const syncFn = () => 'sync result'
      
      const [result, error] = await catchIt(syncFn)
      
      expect(result).toBe('sync result')
      expect(error).toBeUndefined()
    })

    it('应该正确处理抛出错误的同步函数', async () => {
      const errorValue = new Error('sync error')
      const syncFn = () => {
        throw errorValue
      }
      
      const [result, error] = await catchIt(syncFn)
      
      expect(result).toBeUndefined()
      expect(error).toBe(errorValue)
    })

    it('应该正确处理返回不同数据类型的同步函数', async () => {
      // 数字
      const [numberResult] = await catchIt(() => 42)
      expect(numberResult).toBe(42)

      // 字符串
      const [stringResult] = await catchIt(() => 'hello')
      expect(stringResult).toBe('hello')

      // 对象
      const obj = { test: true }
      const [objectResult] = await catchIt(() => obj)
      expect(objectResult).toBe(obj)

      // 数组
      const arr = [1, 2, 3]
      const [arrayResult] = await catchIt(() => arr)
      expect(arrayResult).toBe(arr)

      // boolean
      const [boolResult] = await catchIt(() => true)
      expect(boolResult).toBe(true)

      // null
      const [nullResult] = await catchIt(() => null)
      expect(nullResult).toBeNull()

      // undefined
      const [undefinedResult] = await catchIt(() => undefined)
      expect(undefinedResult).toBeUndefined()
    })

    it('应该确保同步函数被调用', async () => {
      const mockFn = vi.fn(() => 'test')
      
      await catchIt(mockFn)
      
      expect(mockFn).toHaveBeenCalledOnce()
    })
  })

  describe('处理返回 Promise 的函数', () => {
    it('应该正确处理返回成功 Promise 的函数', async () => {
      const asyncFn = () => Promise.resolve('async result')
      
      const [result, error] = await catchIt(asyncFn)
      
      expect(result).toBe('async result')
      expect(error).toBeUndefined()
    })

    it('应该正确处理返回失败 Promise 的函数', async () => {
      const errorValue = new Error('async error')
      const asyncFn = () => Promise.reject(errorValue)
      
      const [result, error] = await catchIt(asyncFn)
      
      expect(result).toBeUndefined()
      expect(error).toBe(errorValue)
    })

    it('应该正确处理返回不同数据类型 Promise 的函数', async () => {
      // 数字
      const [numberResult] = await catchIt(() => Promise.resolve(123))
      expect(numberResult).toBe(123)

      // 对象
      const obj = { async: true }
      const [objectResult] = await catchIt(() => Promise.resolve(obj))
      expect(objectResult).toBe(obj)
    })

    it('应该确保返回 Promise 的函数被调用', async () => {
      const mockAsyncFn = vi.fn(() => Promise.resolve('test'))
      
      await catchIt(mockAsyncFn)
      
      expect(mockAsyncFn).toHaveBeenCalledOnce()
    })
  })

  describe('边界情况', () => {
    it('应该正确处理函数中抛出的同步错误', async () => {
      const syncError = new Error('sync throw error')
      const errorFn = () => {
        throw syncError
      }
      
      const [result, error] = await catchIt(errorFn)
      
      expect(result).toBeUndefined()
      expect(error).toBe(syncError)
    })

    it('应该正确处理 Promise 链中的错误', async () => {
      const chainError = new Error('chain error')
      const promise = Promise.resolve()
        .then(() => {
          throw chainError
        })
      
      const [result, error] = await catchIt(promise)
      
      expect(result).toBeUndefined()
      expect(error).toBe(chainError)
    })

    it('应该正确处理延迟的 Promise', async () => {
      const delayedPromise = new Promise<string>((resolve) => {
        setTimeout(() => resolve('delayed result'), 10)
      })
      
      const [result, error] = await catchIt(delayedPromise)
      
      expect(result).toBe('delayed result')
      expect(error).toBeUndefined()
    })

    it('应该正确处理返回 falsy 值的函数', async () => {
      // 返回 0
      const [zeroResult] = await catchIt(() => 0)
      expect(zeroResult).toBe(0)

      // 返回空字符串
      const [emptyStringResult] = await catchIt(() => '')
      expect(emptyStringResult).toBe('')

      // 返回 false
      const [falseResult] = await catchIt(() => false)
      expect(falseResult).toBe(false)

      // 返回 null
      const [nullResult] = await catchIt(() => null)
      expect(nullResult).toBeNull()

      // 返回 undefined
      const [undefinedResult] = await catchIt(() => undefined)
      expect(undefinedResult).toBeUndefined()
    })
  })

  describe('类型安全性', () => {
    it('应该保持正确的类型推导 - Promise', async () => {
      // TypeScript 编译时应该能正确推导类型
      const stringPromise = Promise.resolve('string')
      const [stringResult] = await catchIt(stringPromise)
      // stringResult 应该被推导为 string | undefined

      const numberPromise = Promise.resolve(42)
      const [numberResult] = await catchIt(numberPromise)
      // numberResult 应该被推导为 number | undefined

      // 运行时验证
      expect(typeof stringResult).toBe('string')
      expect(typeof numberResult).toBe('number')
    })

    it('应该保持正确的类型推导 - 同步函数', async () => {
      const stringFn = () => 'hello'
      const [stringResult] = await catchIt(stringFn)

      const numberFn = () => 42
      const [numberResult] = await catchIt(numberFn)

      // 运行时验证
      expect(typeof stringResult).toBe('string')
      expect(typeof numberResult).toBe('number')
    })

    it('应该保持正确的类型推导 - 异步函数', async () => {
      const asyncStringFn = () => Promise.resolve('async hello')
      const [asyncStringResult] = await catchIt(asyncStringFn)

      const asyncNumberFn = () => Promise.resolve(100)
      const [asyncNumberResult] = await catchIt(asyncNumberFn)

      // 运行时验证
      expect(typeof asyncStringResult).toBe('string')
      expect(typeof asyncNumberResult).toBe('number')
    })
  })

  describe('实际使用场景', () => {
    it('应该适用于 API 调用场景', async () => {
      // 模拟成功的 API 调用
      const mockApiCall = () => Promise.resolve({ 
        data: { id: 1, name: 'test' }, 
        status: 200 
      })
      
      const [result, error] = await catchIt(mockApiCall)
      
      expect(result).toEqual({ data: { id: 1, name: 'test' }, status: 200 })
      expect(error).toBeUndefined()
      
      // 模拟失败的 API 调用
      const failedApiCall = () => Promise.reject({ 
        status: 404, 
        message: 'Not Found' 
      })
      
      const [failedResult, apiError] = await catchIt(failedApiCall)
      
      expect(failedResult).toBeUndefined()
      expect(apiError).toEqual({ status: 404, message: 'Not Found' })
    })

    it('应该适用于文件操作场景', async () => {
      // 模拟成功的文件读取
      const mockFileRead = () => Promise.resolve('file content')
      
      const [content, error] = await catchIt(mockFileRead)
      
      expect(content).toBe('file content')
      expect(error).toBeUndefined()
      
      // 模拟失败的文件读取
      const failedFileRead = () => Promise.reject(new Error('File not found'))
      
      const [failedContent, fileError] = await catchIt(failedFileRead)
      
      expect(failedContent).toBeUndefined()
      expect(fileError).toBeInstanceOf(Error)
      expect((fileError as Error).message).toBe('File not found')
    })

    it('应该适用于数据解析场景', async () => {
      // 模拟成功的 JSON 解析
      const jsonParseSuccess = () => JSON.parse('{"key": "value"}')
      
      const [parsed, parseError] = await catchIt(jsonParseSuccess)
      
      expect(parsed).toEqual({ key: 'value' })
      expect(parseError).toBeUndefined()
      
      // 模拟失败的 JSON 解析
      const jsonParseFailed = () => JSON.parse('invalid json')
      
      const [failedParsed, jsonError] = await catchIt(jsonParseFailed)
      
      expect(failedParsed).toBeUndefined()
      expect(jsonError).toBeInstanceOf(SyntaxError)
    })
  })

  describe('处理 PromiseLike 对象', () => {
    it('应该正确处理自定义的 PromiseLike 对象', async () => {
      // 创建自定义的 PromiseLike 对象
      const customPromiseLike = {
        then<TResult1 = string, TResult2 = never>(
          onfulfilled?: ((value: string) => TResult1 | PromiseLike<TResult1>) | null | undefined,
          onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null | undefined
        ): PromiseLike<TResult1 | TResult2> {
          try {
            const result = onfulfilled?.('custom promise result')
            return Promise.resolve(result as TResult1)
          } catch (error) {
            return onrejected ? Promise.resolve(onrejected(error)) : Promise.reject(error)
          }
        }
      }
      
      const [result, error] = await catchIt(customPromiseLike)
      
      expect(result).toBe('custom promise result')
      expect(error).toBeUndefined()
    })

    it('应该正确处理失败的 PromiseLike 对象', async () => {
      const customError = new Error('custom promise error')
      const failingPromiseLike = {
        then<TResult1 = never, TResult2 = never>(
          onfulfilled?: ((value: never) => TResult1 | PromiseLike<TResult1>) | null | undefined,
          onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null | undefined
        ): PromiseLike<TResult1 | TResult2> {
          if (onrejected) {
            return Promise.resolve(onrejected(customError))
          }
          return Promise.reject(customError)
        }
      }
      
      const [result, error] = await catchIt(failingPromiseLike)
      
      expect(result).toBeUndefined()
      expect(error).toBe(customError)
    })

    it('应该正确处理返回 PromiseLike 的函数', async () => {
      const customPromiseLike = {
        then<TResult1 = number, TResult2 = never>(
          onfulfilled?: ((value: number) => TResult1 | PromiseLike<TResult1>) | null | undefined,
          onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null | undefined
        ): PromiseLike<TResult1 | TResult2> {
          try {
            const result = onfulfilled?.(42)
            return Promise.resolve(result as TResult1)
          } catch (error) {
            return onrejected ? Promise.resolve(onrejected(error)) : Promise.reject(error)
          }
        }
      }
      
      const fn = () => customPromiseLike
      const [result, error] = await catchIt(fn)
      
      expect(result).toBe(42)
      expect(error).toBeUndefined()
    })

    it('应该正确处理第三方库的 PromiseLike 对象', async () => {
      // 模拟第三方库的 PromiseLike 实现 (如 jQuery.Deferred, Bluebird 等)
      class CustomPromise<T> {
        private value!: T
        private isResolved: boolean = false
        private isRejected: boolean = false
        private rejectionReason: any

        constructor(executor: (resolve: (value: T) => void, reject: (reason: any) => void) => void) {
          const resolve = (value: T) => {
            this.value = value
            this.isResolved = true
          }
          
          const reject = (reason: any) => {
            this.rejectionReason = reason
            this.isRejected = true
          }
          
          try {
            executor(resolve, reject)
          } catch (error) {
            reject(error)
          }
        }

        then<TResult1 = T, TResult2 = never>(
          onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null | undefined,
          onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null | undefined
        ): PromiseLike<TResult1 | TResult2> {
          if (this.isResolved && onfulfilled) {
            try {
              const result = onfulfilled(this.value)
              return Promise.resolve(result)
            } catch (error) {
              return Promise.reject(error)
            }
          } else if (this.isRejected && onrejected) {
            try {
              const result = onrejected(this.rejectionReason)
              return Promise.resolve(result)
            } catch (error) {
              return Promise.reject(error)
            }
          } else if (this.isRejected) {
            return Promise.reject(this.rejectionReason)
          }
          
          return Promise.resolve(this.value as unknown as TResult1)
        }
      }
      
      const customPromise = new CustomPromise<string>((resolve) => {
        resolve('third party promise')
      })
      
      const [result, error] = await catchIt(customPromise)
      
      expect(result).toBe('third party promise')
      expect(error).toBeUndefined()
    })
  })

  describe('类型判断优化', () => {
    it('应该支持联合类型的类型判断', async () => {
      // 成功情况的类型判断
      const successResult = await catchIt(Promise.resolve('success'))
      if (successResult[1] === undefined) {
        // 在这个分支中，TypeScript 应该能够推断出 successResult[0] 是 string 类型
        expect(typeof successResult[0]).toBe('string')
        expect(successResult[0]).toBe('success')
      }

      // 失败情况的类型判断
      const failureResult = await catchIt(Promise.reject(new Error('failed')))
      if (failureResult[0] === undefined) {
        // 在这个分支中，TypeScript 应该能够推断出 failureResult[1] 是 unknown 类型
        expect(failureResult[1]).toBeInstanceOf(Error)
        expect((failureResult[1] as Error).message).toBe('failed')
      }
    })

    it('应该支持函数的类型判断', async () => {
      const fn = () => 42
      const result = await catchIt(fn)
      
      if (result[1] === undefined) {
        // 成功情况下，result[0] 应该是 number 类型
        expect(typeof result[0]).toBe('number')
        expect(result[0]).toBe(42)
      }
    })
  })
})
