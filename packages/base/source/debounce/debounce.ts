/**
 * 防抖装饰器 - 基于 TC39 Stage 3 Decorators 提案
 * 在最后一次调用后等待指定时间才执行函数
 */

/** 把任意函数包装成防抖函数。 */
export function debounce<A extends unknown[], R>(fn: (...args: A) => R, wait: number): (...args: A) => Promise<Awaited<R>> {
  let timeout: ReturnType<typeof setTimeout> | null = null
  let pending: Array<{
    resolve(value: Awaited<R>): void
    reject(reason: unknown): void
  }> = []

  function debounced(this: unknown, ...args: A): Promise<Awaited<R>> {
    return new Promise((resolve, reject) => {
      pending.push({ resolve, reject })
      if (timeout) clearTimeout(timeout)

      timeout = setTimeout(async () => {
        const waiters = pending
        pending = []
        timeout = null
        try {
          const result = await Promise.resolve(fn.apply(this, args))
          for (const waiter of waiters) waiter.resolve(result as Awaited<R>)
        } catch (error) {
          for (const waiter of waiters) waiter.reject(error)
        }
      }, wait)
    })
  }

  return debounced
}

/** TC39 Stage 3 方法装饰器；每个实例拥有独立的防抖计时器。 */
export function debounceMethod<T extends (...args: never[]) => Promise<unknown>>(wait: number) {
  return function (originalMethod: T, context: ClassMethodDecoratorContext): T {
    // 每个实例独立
    context.addInitializer(function (this: unknown) {
      const self = this as { [key: string | symbol]: unknown }
      const debouncedMethod = debounce(originalMethod.bind(self) as (...args: never[]) => Promise<unknown>, wait)
      self[context.name] = debouncedMethod
    })
    return originalMethod
  }
}
