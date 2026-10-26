/**
 * 防抖装饰器 - 基于 TC39 Stage 3 Decorators 提案
 * 在最后一次调用后等待指定时间才执行函数
 */

// 通用防抖函数
export function debounceFn<A extends unknown[], R>(fn: (...args: A) => R, wait: number): (...args: A) => R {
  let timeout: ReturnType<typeof setTimeout> | null = null

  function debounced(this: unknown, ...args: A): Promise<Awaited<R>> {
    return new Promise((resolve, reject) => {
      if (timeout) clearTimeout(timeout)

      timeout = setTimeout(async () => {
        try {
          const result = await Promise.resolve(fn.apply(this, args))
          resolve(result as Awaited<R>)
        } catch (error) {
          reject(error)
        }
      }, wait)
    })
  }

  return debounced as unknown as (...args: A) => R
}

// TC39 Stage 3 装饰器实现
export function debounce<T extends (...args: never[]) => unknown>(wait: number) {
  return function (originalMethod: T, context: ClassMethodDecoratorContext): T {
    // 每个实例独立
    context.addInitializer(function (this: unknown) {
      const self = this as { [key: string | symbol]: unknown }
      const debouncedMethod = debounceFn(originalMethod.bind(self) as (...args: never[]) => unknown, wait)
      self[context.name] = debouncedMethod
    })
    return originalMethod
  }
}
