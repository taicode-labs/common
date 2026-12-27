import type { ReactNode } from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'
import { SurfaceCardShell } from './surface-card/index.js'

export type EmptyPlaceholderVariant = 'inline' | 'page'

export interface EmptyPlaceholderProps {
  /**
   * `inline`：位于已有表面内部（表格、卡片、弹窗），不绘制第二层背景、边框或阴影。
   * `page`：作为独立页面内容，由 SurfaceCardShell 提供唯一表面。
   */
  readonly variant?: EmptyPlaceholderVariant
  readonly className?: string
  readonly children: ReactNode
}

/**
 * 空区域的布局容器。
 *
 * 只负责占位、居中与表面归属，不承载标题、图标或业务动作。
 * 标准空态内容使用 `EmptyView`；自定义占位内容也可以直接放进本组件。
 */
export function EmptyPlaceholder(props: EmptyPlaceholderProps) {
  const { variant = 'inline', className, children } = props

  if (variant === 'page') {
    return (
      <SurfaceCardShell
        data-slot="empty-placeholder"
        data-variant="page"
        className={mergeClassNames('min-h-60 md:min-h-72', className)}
      >
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
          {children}
        </div>
      </SurfaceCardShell>
    )
  }

  return (
    <div
      data-slot="empty-placeholder"
      data-variant="inline"
      className={mergeClassNames(
        'flex min-h-60 w-full flex-col items-center justify-center px-4 py-10 text-center',
        className,
      )}
    >
      {children}
    </div>
  )
}
