import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'

import type { AccessControl } from './access-control.js'

const AccessControlContext = createContext<AccessControl | null>(null)

export type AccessControlProviderProps = {
  /** 应用自己持有并配置好的实例；守卫与组件必须拿到同一个对象 */
  control: AccessControl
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

/** 读取当前应用的访问控制实例；需要随加载结果重渲染时用 `useServiceState(control)` 订阅 */
export function useAccessControl(): AccessControl {
  const control = useContext(AccessControlContext)

  if (control === null) {
    throw new Error('useAccessControl 必须在 AccessControlProvider 内部使用')
  }

  return control
}
