import type { ReactNode } from 'react'

import { Button } from '../ui/button.js'
import { mergeClassNames } from '../utils/merge-class-names/index.js'

export interface EmptyViewAction {
  readonly label: string
  readonly onClick: () => void
  readonly icon?: ReactNode
  /** 页面工具行已有同权重主操作时使用 `outline`，避免重复强调 */
  readonly variant?: 'default' | 'outline'
}

export interface EmptyViewProps {
  readonly icon?: ReactNode
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly action?: EmptyViewAction
  readonly className?: string
}

/**
 * 标准空态内容。
 *
 * 只表达「为什么这里没有内容」以及下一步动作，不假设自己处在哪一层表面里。
 * 区域大小与表面由容器决定：卡片/表格内使用 `EmptyPlaceholder` 的 inline 形态，
 * 独立页面使用 page 形态。这样组件内部永远不会生成第二层卡片。
 */
export function EmptyView(props: EmptyViewProps) {
  const { icon, title, description, action, className } = props

  return (
    <div
      data-slot="empty-view"
      className={mergeClassNames('flex min-w-0 max-w-md flex-col items-center text-center', className)}
    >
      {icon !== undefined && (
        <div
          data-slot="empty-view-icon"
          className="mb-3 flex size-11 shrink-0 items-center justify-center rounded-full bg-(--cf-surface-fill) text-muted-foreground [&_svg]:size-5"
        >
          {icon}
        </div>
      )}
      <h3 data-slot="empty-view-title" className="text-ui-md font-semibold text-foreground">
        {title}
      </h3>
      {description !== undefined && (
        <p
          data-slot="empty-view-description"
          className="mt-1.5 max-w-sm text-balance text-ui-sm text-muted-foreground"
        >
          {description}
        </p>
      )}
      {action !== undefined && (
        <div data-slot="empty-view-action" className="mt-4">
          <Button type="button" onClick={action.onClick} variant={action.variant ?? 'default'}>
            {action.icon}
            {action.label}
          </Button>
        </div>
      )}
    </div>
  )
}
