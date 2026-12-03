import { forwardRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export type SurfaceCardShellProps = ComponentProps<'section'>

/**
 * 所有单一表面容器的唯一外壳。
 *
 * 圆角、描边和阴影统一由 `.surface-card` 提供，业务侧只负责布局与溢出策略。
 */
export const SurfaceCardShell = forwardRef<HTMLElement, SurfaceCardShellProps>(
  function SurfaceCardShell(props, ref) {
    const { className, ...rest } = props

    return (
      <section
        ref={ref}
        className={mergeClassNames('surface-card flex min-w-0 flex-col overflow-hidden', className)}
        {...rest}
      />
    )
  },
)

export interface SurfaceCardHeaderProps extends ComponentProps<'header'> {
  /** 与内容面叠放时，给内容面的负外边距预留空间 */
  readonly bodyOverlay?: boolean
}

export function SurfaceCardHeader(props: SurfaceCardHeaderProps) {
  const { bodyOverlay = false, className, ...rest } = props

  return (
    <header
      className={mergeClassNames(
        'flex h-11 shrink-0 items-center justify-between gap-3 bg-(--cf-surface-elevated) px-4',
        bodyOverlay && 'pb-2 pl-4 pr-2',
        className,
      )}
      {...rest}
    />
  )
}

export interface SurfaceCardBodyProps extends ComponentProps<'div'> {
  /** 白色内容面向上叠入标题条，只保留一条上沿描边 */
  readonly bodyOverlay?: boolean
}

export function SurfaceCardBody(props: SurfaceCardBodyProps) {
  const { bodyOverlay = false, className, ...rest } = props

  return (
    <div
      className={mergeClassNames(
        bodyOverlay
          ? 'relative -mt-2 min-h-0 flex-1 rounded-(--radius-ui-md) border-t border-(--cf-line) bg-card px-4 pb-4 pt-2 shadow-[0_1px_3px_rgb(0_0_0/0.06)]'
          : 'min-h-0 flex-1 border-t border-(--cf-line) px-4 py-4',
        className,
      )}
      {...rest}
    />
  )
}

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
export const SurfaceCard = forwardRef<HTMLElement, SurfaceCardProps>(function SurfaceCard(props, ref) {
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

  if (bare) {
    return <SurfaceCardShell ref={ref} className={className} {...rest}>{children}</SurfaceCardShell>
  }

  return (
    <SurfaceCardShell ref={ref} className={className} {...rest}>
      <SurfaceCardHeader bodyOverlay={bodyOverlay} className={headerClassName}>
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
      </SurfaceCardHeader>
      <SurfaceCardBody bodyOverlay={bodyOverlay} className={bodyClassName}>
        {children}
      </SurfaceCardBody>
    </SurfaceCardShell>
  )
})
