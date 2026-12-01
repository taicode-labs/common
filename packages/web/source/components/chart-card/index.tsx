import type { ComponentProps, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface ChartCardProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** 卡片标题；图表读数的口径放在 description 里，标题只写「这张图是什么」 */
  readonly title: ReactNode
  readonly description?: ReactNode
  /** 右上角操作区：时间范围、图例切换等 */
  readonly actions?: ReactNode
  /** 图表主体；容器高度由调用方决定，卡片只负责留白与边框 */
  readonly children: ReactNode
  readonly bodyClassName?: string
}

/**
 * 图表卡片
 *
 * 标题区、描述与操作区的排列在所有统计页保持一致，避免每张图各写一套内边距。
 * 卡片本身不固定高度：同一行里高度由最高的卡片决定，图表用 `h-full` 撑满即可。
 */
export function ChartCard(props: ChartCardProps) {
  const { title, description, actions, children, className, bodyClassName, ...rest } = props

  return (
    <section className={mergeClassNames('surface-card flex min-w-0 flex-col', className)} {...rest}>
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-ui-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
          {description !== undefined && (
            <p className="mt-0.5 text-ui-xs leading-5 text-muted-foreground">{description}</p>
          )}
        </div>
        {actions !== undefined && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </header>
      <div className={mergeClassNames('min-h-0 flex-1 px-4 py-4', bodyClassName)}>{children}</div>
    </section>
  )
}
