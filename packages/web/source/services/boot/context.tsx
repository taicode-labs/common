import { createBootScope } from '@taicode/common-base/boot'
import { useEffect, useState } from 'react'

import { BootContext } from './boot-context.js'

import type { BootDefinition, BootScope } from '@taicode/common-base/boot'

export interface BootProviderProps {
  /** 应用模块定义；调用方应 memo 稳定引用（变化会重建作用域） */
  definition: BootDefinition
  children: React.ReactNode
  /** 初始化完成前渲染的内容（默认 `null`） */
  fallback?: React.ReactNode
  /** 初始化失败的额外回调；错误仍会被抛出，交给 React error boundary */
  onError?: (error: unknown) => void
  /** 现成实例覆盖（等价旧 `useValue`）；被覆盖的 module 不执行生命周期 */
  overrides?: ReadonlyArray<readonly [unknown, unknown]>
}

type BootState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly scope: BootScope }
  | { readonly status: 'error'; readonly scope: BootScope; readonly error: unknown }

/**
 * web 根作用域：创建一次 `BootScope`，挂载时 `init()`，卸载 / HMR 时 `dispose()`。
 *
 * **初始化完成前不渲染 children**：新内核不再像旧 registry 那样在 render 期惰性创建服务，
 * 因此组件只在「全部模块可用」后挂载。需要 loading 态就传 `fallback`。
 */
export function BootProvider(props: BootProviderProps) {
  const { definition, children, fallback = null, onError, overrides } = props
  const [state, setState] = useState<BootState>({ status: 'loading' })

  useEffect(() => {
    let active = true
    const scope = createBootScope(definition)

    for (const [token, value] of overrides ?? []) {
      scope.override(token, value)
    }

    scope.init().then(
      () => {
        if (active) {
          setState({ status: 'ready', scope })
        }
      },
      (error: unknown) => {
        if (active) {
          onError?.(error)
          setState({ status: 'error', scope, error })
        }
      },
    )

    return () => {
      active = false
      void scope.dispose()
    }
  }, [definition, onError, overrides])

  if (state.status === 'error') {
    throw state.error
  }
  if (state.status !== 'ready') {
    return <>{fallback}</>
  }

  return <BootContext.Provider value={{ scope: state.scope }}>{children}</BootContext.Provider>
}
