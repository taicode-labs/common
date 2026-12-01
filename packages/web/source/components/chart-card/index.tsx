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
 * 结构对齐 Cloudflare 的图表卡片：浅灰标题条 + 白色绘图区，整体 8px 圆角、
 * 1px 细描边，不使用阴影。标题条只放「这张图是什么」，口径说明跟在标题后面，
 * 避免每张卡片都多出一行描述把图表往下压。
 *
 * 卡片本身不固定高度：同一行里高度由最高的卡片决定，图表用 `h-full` 撑满即可。
 */
export function ChartCard(props: ChartCardProps) {
  const { title, description, actions, children, className, bodyClassName, ...rest } = props

  return (
    <section
      className={mergeClassNames(
        'flex min-w-0 flex-col overflow-hidden rounded-(--radius-ui-lg) bg-card ring-1 ring-border',
        'shadow-[0_1px_2px_rgb(0_0_0/0.04)]',
        className,
      )}
      {...rest}
    >
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 bg-(--cf-surface-elevated) pb-2 pl-4 pr-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="shrink-0 text-ui-sm font-medium text-muted-foreground">{title}</h2>
          {description !== undefined && (
            <p className="min-w-0 truncate text-ui-2xs text-muted-foreground">{description}</p>
          )}
        </div>
        {actions !== undefined && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </header>
      {/*
       * 白色内容面从标题条下方叠进去，只靠圆角和一层很轻的阴影分层。
       * 内容面只补上沿一条 1px 描边，让白色纸面在灰色标题条下有清晰的上边界；
       * 左右两侧交给外层 ring，不再加第二圈整框，避免出现双层边框。
       */}
      <div className={mergeClassNames(
        'relative -mt-2 min-h-0 flex-1 rounded-(--radius-ui-lg) border-t border-(--cf-line) bg-card px-4 pb-4 pt-2',
        'shadow-[0_1px_3px_rgb(0_0_0/0.06)]',
        bodyClassName,
      )}
      >
        {children}
      </div>
    </section>
  )
}
