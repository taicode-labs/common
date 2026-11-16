import { reaction } from 'mobx'
import { useContext, useEffect, useState } from 'react'

import { BootContext } from './boot-context.js'

import type { BootDefinition, BootScope } from '@taicode/common-base/boot'

/** 取当前 BootProvider 的作用域；不在 Provider 内直接抛错（与旧 `useService` 一致） */
export function useBootScope(): BootScope {
  const value = useContext(BootContext)
  if (value === null) {
    throw new Error('Must be a child of BootProvider.')
  }
  return value.scope
}

/**
 * 从当前 `BootProvider` 作用域取模块，并用 MobX `reaction` 订阅 selector。
 *
 * 语义与旧 `useService` 对齐：无 selector 时监听整个模块，有 selector 时只在结果变化时刷新。
 * children 只在 boot 完成后挂载，因此这里可以安全地同步 `scope.get()`。
 */
export function useModule<T>(token: unknown): T
export function useModule<T, U>(token: unknown, selector: (module: T) => U): U
export function useModule<T, U = T>(token: unknown, selector?: (module: T) => U): T | U {
  const scope = useBootScope()
  const [, refresh] = useState({})

  useEffect(() => {
    const module = scope.get<T>(token)
    const dispose = reaction(
      () => (selector ? selector(module) : module),
      () => refresh({}),
    )
    return dispose
  }, [scope, token, selector])

  const module = scope.get<T>(token)
  return selector ? selector(module) : module
}

/**
 * 创建挂在当前作用域下的**局部作用域**（旧 `useLocalService` 的替代）。
 *
 * `definition` 必须在调用方 memo 稳定：变化会销毁旧作用域并重建。初始化完成前返回
 * `undefined`，调用方自行决定 loading / 空态；初始化失败会在下一次渲染抛出，交给
 * React error boundary。
 */
export function useScopedModule<T>(definition: BootDefinition, token: unknown): T | undefined {
  const parent = useBootScope()
  const [value, setValue] = useState<T>()
  const [error, setError] = useState<unknown>()

  useEffect(() => {
    let active = true
    const scope = parent.child(definition)

    scope.init().then(
      () => {
        if (active) {
          setValue(scope.get<T>(token))
        }
      },
      (reason: unknown) => {
        if (active) {
          setError(reason)
        }
      },
    )

    return () => {
      active = false
      void scope.dispose()
    }
  }, [parent, definition, token])

  if (error !== undefined) {
    throw error
  }
  return value
}
