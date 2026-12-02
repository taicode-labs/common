import type { ComponentProps, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface SurfaceCardProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** 卡片标题，只写「这一块是什么」 */
  readonly title?: ReactNode
  /** 口径说明，跟在标题后面，不单独占一行 */
  readonly description?: ReactNode
  /** 右上角操作区：嵌入标题条，统一使用小号按钮 */
  readonly actions?: ReactNode
  readonly children: ReactNode
  readonly bodyClassName?: string
  /** 不渲染标题条，仅保留内容面 */
  readonly bare?: boolean
  /** 图表卡：白色内容面向上叠入标题条，只保留一条上沿描边 */
  readonly bodyOverlay?: boolean
  readonly headerClassName?: string
}

/**
 * Dashboard 分区 / 图表的唯一表面。
 *
 * 浅灰标题条 + 白色内容面、8px 圆角、1px 描边、极轻阴影；卡片内部不再套第二层卡片。
 * `SectionCard`、`ChartCard` 都基于它，避免各页面自己拼 `h2 + border-b`。
 */
export function SurfaceCard(props: SurfaceCardProps) {
  const {
    title,
    description,
    actions,
    children,
    className,
    bodyClassName,
    headerClassName,
    bare = false,
    bodyOverlay = false,
    ...rest
  } = props

  const shellClassName = mergeClassNames(
    'flex min-w-0 flex-col rounded-(--radius-ui-lg) bg-card ring-1 ring-border',
    'shadow-[0_1px_2px_rgb(0_0_0/0.04)]',
    !bare && 'overflow-hidden',
    className,
  )

  if (bare) {
    return <section className={shellClassName} {...rest}>{children}</section>
  }

  return (
    <section className={shellClassName} {...rest}>
      <header className={mergeClassNames(
        'flex h-11 shrink-0 items-center justify-between gap-3 bg-(--cf-surface-elevated) px-4',
        bodyOverlay && 'pb-2 pl-4 pr-2',
        headerClassName,
      )}>
        <div className="flex min-w-0 items-baseline gap-2">
          {title !== undefined && (
            <h2 className="shrink-0 text-ui-sm font-medium text-muted-foreground">{title}</h2>
          )}
          {description !== undefined && (
            <p className="min-w-0 truncate text-ui-2xs text-muted-foreground">{description}</p>
          )}
        </div>
        {actions !== undefined && (
          <div className={mergeClassNames('flex shrink-0 items-center', bodyOverlay ? 'gap-1' : 'gap-2')}>
            {actions}
          </div>
        )}
      </header>
      <div className={mergeClassNames(
        bodyOverlay
          ? 'relative -mt-2 min-h-0 flex-1 rounded-(--radius-ui-lg) border-t border-(--cf-line) bg-card px-4 pb-4 pt-2 shadow-[0_1px_3px_rgb(0_0_0/0.06)]'
          : 'min-h-0 flex-1 border-t border-(--cf-line) px-4 py-4',
        bodyClassName,
      )}>
        {children}
      </div>
    </section>
  )
}
