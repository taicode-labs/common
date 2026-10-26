/**
 * 防抖装饰器 - 基于 TC39 Stage 3 Decorators 提案
 * 在最后一次调用后等待指定时间才执行函数
 */

// 通用防抖函数
export function debounceFn<T extends (...args: any[]) => any>(
  fn: T,
  wait: number
): T {
  let timeout: ReturnType<typeof setTimeout> | null = null

  function debounced(this: any, ...args: any[]) {
    return new Promise((resolve, reject) => {
      if (timeout) clearTimeout(timeout)
      
      timeout = setTimeout(async () => {
        try {
          const result = await Promise.resolve(fn.apply(this, args))
          resolve(result)
        } catch (error) {
          reject(error)
        }
      }, wait)
    })
  }

  return debounced as T
}

// TC39 Stage 3 装饰器实现
export function debounce<T extends (...args: any[]) => any>(wait: number) {
  return function (originalMethod: T, context: ClassMethodDecoratorContext): T {
    // 每个实例独立
    context.addInitializer(function () {
      const self = this as any
      const debouncedMethod = debounceFn(originalMethod.bind(self), wait)
      self[context.name] = debouncedMethod
    })
    return originalMethod
  }
}
