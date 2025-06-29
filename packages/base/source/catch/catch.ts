// 辅助函数：检查是否为 PromiseLike
function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return value != null && typeof value === 'object' && 'then' in value && typeof value.then === 'function'
}

type CatchType<F extends () => unknown> = F extends () => PromiseLike<infer R> ? R : F extends () => infer R ? R : never

/**
 * 通用错误捕获函数，支持 PromiseLike 和函数执行
 * 将结果转换成 [result, error] 的形式
 */
export async function catchIt<T>(input: PromiseLike<T>): Promise<[T | undefined, unknown]>
export async function catchIt<F extends () => unknown>(input: F): Promise<[CatchType<F> | undefined, unknown]>
export async function catchIt<T, F extends () => unknown>(
  input: PromiseLike<T> | F
): Promise<[T | CatchType<F> | undefined, unknown]> {
  const returned: [T | CatchType<F> | undefined, unknown] = [undefined, undefined]

  try {
    if (isPromiseLike(input)) {
      // 处理 PromiseLike
      await Promise.resolve(input)
        .then((result) => (returned[0] = result as T))
        .catch((error: unknown) => (returned[1] = error))
    } else if (typeof input === 'function') {
      // 处理函数
      const result = input()
      if (isPromiseLike(result)) {
        // 如果函数返回 PromiseLike，递归调用
        return catchIt(result) as Promise<[CatchType<F> | undefined, unknown]>
      } else {
        returned[0] = result as CatchType<F>
      }
    }
  } catch (error) {
    returned[1] = error
  }

  return returned
}
