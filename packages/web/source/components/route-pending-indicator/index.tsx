export interface RoutePendingIndicatorProps {
  /** 进度条的 aria-label */
  label?: string
}

/**
 * 路由切换时显示的顶部进度条组件
 *
 * @example
 * ```tsx
 * import { RoutePendingIndicator } from '@taicode/common-web/components/route-pending-indicator'
 *
 * const router = createRouter({
 *   routeTree,
 *   defaultPendingComponent: RoutePendingIndicator,
 * })
 * ```
 */
export function RoutePendingIndicator(params: RoutePendingIndicatorProps) {
  const { label = 'Loading' } = params

  return (
    <div
      role="progressbar"
      aria-label={label}
      className="fixed inset-x-0 top-0 z-100 h-0.5 overflow-hidden bg-primary/20"
    >
      <div className="h-full w-2/5 animate-pulse bg-primary motion-reduce:animate-none" />
    </div>
  )
}
