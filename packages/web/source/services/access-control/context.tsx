import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'

import { useOptionalCore } from '../../core/router.js'
import type { WebAccessControl } from '../../core/access-control.js'

const AccessControlContext = createContext<WebAccessControl | null>(null)

export type AccessControlProviderProps = {
  /** 应用自己持有并配置好的实例；守卫与组件必须拿到同一个对象 */
  control: WebAccessControl
  children?: ReactNode
}

/**
 * 把访问控制实例注入 React 树。
 * 实例由应用创建（其中包含 loader 配置），common-web 不注册任何全局单例。
 */
export function AccessControlProvider(props: AccessControlProviderProps) {
  return (
    <AccessControlContext.Provider value={props.control}>
      {props.children}
    </AccessControlContext.Provider>
  )
}

/**
 * 读取当前应用的访问控制实例。
 *
 * 标准应用由 `defineWeb({ accessControl })` 注入 core，无需再包 Provider；独立预览或
 * 组件单测仍可用 `AccessControlProvider` 覆盖。需要随加载结果重渲染时用
 * `useServiceState(control)` 订阅。
 */
export function useAccessControl(): WebAccessControl {
  const provided = useContext(AccessControlContext)
  const core = useOptionalCore()
  const control = provided ?? core?.accessControl

  if (control === undefined) {
    throw new Error('useAccessControl 需要 defineWeb({ accessControl }) 或 AccessControlProvider')
  }

  return control
}
