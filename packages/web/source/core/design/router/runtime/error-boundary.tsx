import { Component } from 'react'

import { markErrorHandled } from '../../../builtin/errors/index.js'

import type { ErrorInfo, ReactNode } from 'react'

export interface WebErrorBoundaryProps {
  /** 出错时渲染的内容；函数形式能拿到错误与重置回调 */
  readonly fallback: ReactNode | ((error: unknown, reset: () => void) => ReactNode)
  readonly onError?: (error: unknown, info: ErrorInfo) => void
  readonly children?: ReactNode
}

interface WebErrorBoundaryState {
  readonly failed: boolean
  readonly error?: unknown
}

/**
 * 内核内部的错误边界。
 *
 * 内核自动在两层挂它：每个路由节点的页面内容（有效组件为「本节点 `error` ?? 链上最近」）
 * 与整个应用（外壳、路由出口、Toaster 所在层，由 `ui.error` 兜底）。它不从公共入口导出，
 * 业务只需要声明 `error` / `ui.error`，不需要自己包边界。
 */
export class WebErrorBoundary extends Component<WebErrorBoundaryProps, WebErrorBoundaryState> {
  state: WebErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(error: unknown): WebErrorBoundaryState {
    markErrorHandled(error)
    return { failed: true, error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.onError?.(error, info)
  }

  private readonly reset = (): void => {
    this.setState({ failed: false, error: undefined })
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { fallback } = this.props
    return typeof fallback === 'function' ? fallback(this.state.error, this.reset) : fallback
  }
}
