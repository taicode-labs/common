import { useState } from 'react'

/**
 * 页面级临时状态：随组件挂载存在、随卸载消失，**不进模块图**。
 *
 * 它和 service 的区别是生命周期归属：service 属于应用，这个属于一次页面访问。
 */
export function useDraft(initial: string): {
  readonly value: string
  set(value: string): void
  reset(): void
} {
  const [value, setValue] = useState(initial)
  return {
    value,
    set: setValue,
    reset: () => { setValue(initial) },
  }
}
