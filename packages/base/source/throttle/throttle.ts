/**
 * 节流装饰器 - 基于 TC39 Stage 3 Decorators 提案
 * 限制函数在指定时间内最多执行一次
 */

interface ThrottleOptions {
  leading?: boolean  // 是否在开始时立即执行，默认 true
  trailing?: boolean // 是否在结束时执行最后一次，默认 true
}

type LeadingThrottleOptions = ThrottleOptions & { leading?: true }
type NonLeadingThrottleOptions = ThrottleOptions & { leading: false }

/** 把任意函数包装成节流函数。 */
export function throttle<A extends unknown[], R>(
  fn: (...args: A) => R,
  wait: number,
  options?: LeadingThrottleOptions,
): (...args: A) => R
export function throttle<A extends unknown[], R>(
  fn: (...args: A) => R,
  wait: number,
  options: NonLeadingThrottleOptions,
): (...args: A) => R | undefined
export function throttle<A extends unknown[], R>(
  fn: (...args: A) => R,
  wait: number,
  options: ThrottleOptions,
): (...args: A) => R | undefined
export function throttle<A extends unknown[], R>(fn: (...args: A) => R, wait: number, options: ThrottleOptions = {}): (...args: A) => R | undefined {
  const { leading = true, trailing = true } = options
  let timeout: ReturnType<typeof setTimeout> | null = null
  let lastCallTime: number = 0
  let lastArgs: A | undefined
  let result: R | undefined
  // 用对象属性承载 this，避免 no-this-alias 规则（直接赋值 `var = this` 会被标记）
  const lastThis = { current: undefined as unknown }

  function throttled(this: unknown, ...args: A): R | undefined {
    const now = Date.now()

    // 如果是第一次调用且不允许 leading
    if (lastCallTime === 0 && !leading) {
      lastCallTime = now
    }

    const remaining = wait - (now - lastCallTime)
    lastArgs = args
    lastThis.current = this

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
        result = fn.apply(lastThis.current, lastArgs as A)
      }, remaining)
    }

    return result
  }

  return throttled
}

/** TC39 Stage 3 方法装饰器；每个实例拥有独立的节流计时器。 */
export function throttleMethod<T extends (...args: never[]) => unknown>(wait: number, options?: ThrottleOptions) {
  return function (originalMethod: T, context: ClassMethodDecoratorContext): T {
    const methodKey = context.name
    context.addInitializer(function (this: unknown) {
      const self = this as { [key: string | symbol]: unknown }
      // 只 patch 原型上的原始方法，避免多层嵌套
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(self), methodKey)
      const method = (descriptor?.value ?? originalMethod) as (...args: never[]) => unknown
      const throttledMethod = throttle<never[], unknown>(method.bind(self), wait, options ?? {})
      self[methodKey] = throttledMethod
    })
    return originalMethod
  }
}

export type { ThrottleOptions }
