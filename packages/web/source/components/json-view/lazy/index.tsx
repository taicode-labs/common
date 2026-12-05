import { lazy, Suspense } from 'react'
import type { JsonViewProps } from '../index.js'

// Lazy load JsonView 组件（包含大型 jsoneditor 库）
const JsonViewLazy = lazy(() => import('../index.js').then(m => ({ default: m.JsonView })))

/**
 * JsonView 的 Lazy Loading Wrapper
 *
 * 优化原因:
 * - jsoneditor 库体积很大（~200-300 KB）
 * - 不是所有页面都需要 JSON 编辑器
 * - 使用 lazy loading 减少首屏加载体积
 *
 * @example
 * ```tsx
 * import { JsonView } from '@taicode/common-web/components/json-view/lazy'
 *
 * <JsonView value={data} onChange={handleChange} />
 * ```
 */
export function JsonView(props: JsonViewProps) {
  return (
    <Suspense fallback={
      <div className="flex h-48 items-center justify-center rounded-(--radius-ui-sm) border border-border">
        <div className="text-ui-sm text-muted-foreground">
          Loading JSON Editor...
        </div>
      </div>
    }>
      <JsonViewLazy {...props} />
    </Suspense>
  )
}
