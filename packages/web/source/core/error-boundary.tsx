import { Component } from 'react'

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
 * 标准错误边界。
 *
 * 路由节点与根路由已经由内核挂好边界，应用只有在「路由之外」的子树需要隔离时
 * 才用它（例如 shell 里某个独立区块）。fallback 的签名与 `WebRouteErrorComponent`
 * 一致，错误页组件可以复用。
 */
export class WebErrorBoundary extends Component<WebErrorBoundaryProps, WebErrorBoundaryState> {
  state: WebErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(error: unknown): WebErrorBoundaryState {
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