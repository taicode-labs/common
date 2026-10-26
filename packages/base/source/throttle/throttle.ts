/**
 * 节流装饰器 - 基于 TC39 Stage 3 Decorators 提案
 * 限制函数在指定时间内最多执行一次
 */

interface ThrottleOptions {
  leading?: boolean  // 是否在开始时立即执行，默认 true
  trailing?: boolean // 是否在结束时执行最后一次，默认 true
}

// 通用节流函数
export function throttleFn<T extends (...args: any[]) => any>(
  fn: T, 
  wait: number, 
  options: ThrottleOptions = {}
): T {
  const { leading = true, trailing = true } = options
  let timeout: ReturnType<typeof setTimeout> | null = null
  let lastCallTime: number = 0
  let lastArgs: any[]
  let lastThis: any
  let result: any

  function throttled(this: any, ...args: any[]) {
    const now = Date.now()
    
    // 如果是第一次调用且不允许 leading
    if (lastCallTime === 0 && !leading) {
      lastCallTime = now
    }

    const remaining = wait - (now - lastCallTime)
    lastArgs = args
    lastThis = this

    if (remaining <= 0 || remaining > wait) {
      if (timeout) {
        clearTimeout(timeout)
        timeout = null
      }
      lastCallTime = now
      result = fn.apply(this, args)
    } else if (!timeout && trailing) {
      timeout = setTimeout(() => {
        lastCallTime = leading ? Date.now() : 0
        timeout = null
        result = fn.apply(lastThis, lastArgs)
      }, remaining)
    }

    return result
  }

  return throttled as T
}

// TC39 Stage 3 装饰器实现
export function throttle<T extends (...args: any[]) => any>(
  wait: number, 
  options?: ThrottleOptions
) {
  return function (originalMethod: T, context: ClassMethodDecoratorContext): T {
    const methodKey = context.name
    context.addInitializer(function () {
      const self = this as any
      // 只 patch 原型上的原始方法，避免多层嵌套
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(self), methodKey)
      const method = descriptor?.value ?? originalMethod
      const throttledMethod = throttleFn(method.bind(self), wait, options)
      self[methodKey] = throttledMethod
    })
    return originalMethod
  }
}

export type { ThrottleOptions }
