// 辅助函数：检查是否为 PromiseLike
function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return value != null && typeof value === 'object' && 'then' in value && typeof value.then === 'function'
}

type CatchType<F extends () => unknown> = F extends () => PromiseLike<infer R> ? R : F extends () => infer R ? R : never

/**
 * 成功结果类型：[result, undefined]
 */
export type CatchSuccess<T> = [T, undefined]

/**
 * 失败结果类型：[undefined, error]
 */
export type CatchFailure = [undefined, unknown]

/**
 * 捕获结果联合类型，提供更好的类型判断
 */
export type CatchResult<T> = CatchSuccess<T> | CatchFailure

/**
 * 通用错误捕获函数，支持 PromiseLike 和函数执行
 * 返回 [result, error] 的联合类型，便于类型判断
 */
export async function catchIt<T>(input: PromiseLike<T>): Promise<CatchResult<T>>
export async function catchIt<F extends () => unknown>(input: F): Promise<CatchResult<CatchType<F>>>
export async function catchIt<T, F extends () => unknown>(
  input: PromiseLike<T> | F
): Promise<CatchResult<T | CatchType<F>>> {
  try {
    if (isPromiseLike(input)) {
      // 处理 PromiseLike
      const result = await Promise.resolve(input)
      return [result as T, undefined]
    } else if (typeof input === 'function') {
      // 处理函数
      const result = input()
      if (isPromiseLike(result)) {
        // 如果函数返回 PromiseLike，递归调用
        return catchIt(result) as Promise<CatchResult<T | CatchType<F>>>
      } else {
        return [result as CatchType<F>, undefined]
      }
    }
  } catch (error) {
    return [undefined, error]
  }

  // 这里不应该到达，但为了类型安全
  return [undefined, new Error('Unexpected input type')]
}
