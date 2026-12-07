import type { ReactNode } from 'react'

import { useServiceState } from '../../core/builtin/state/use-service-state.js'
import { useAuth } from '../../services/auth/index.js'

export type CanProps = {
  /** 服务名，即 account 中注册的操作所属 service */
  service: string
  /** 操作名，即路由的 operationId */
  operationId: string
  /** 无权时渲染的内容，默认什么都不渲染 */
  fallback?: ReactNode
  children?: ReactNode
}

/**
 * 按 API 权限控制界面元素显隐。
 *
 * 判定 key 与后端完全一致（service + operationId），不存在第二份权限事实。
 * 这里只负责减少不可用操作，不承担安全职责——服务端网关仍会拦截。
 */
export function Can(props: CanProps) {
  const auth = useAuth()

  // 订阅加载结果：快照就绪后此组件重新渲染
  useServiceState(auth)

  if (!auth.can(props.service, props.operationId)) {
    return <>{props.fallback ?? null}</>
  }

  return <>{props.children}</>
}
