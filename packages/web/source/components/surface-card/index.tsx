import { forwardRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export type SurfaceCardPadding = 'none' | 'default' | 'compact'

export interface SurfaceCardShellProps extends ComponentProps<'section'> {
  /** 独立内容面的内边距；默认由业务布局决定 */
  readonly padding?: SurfaceCardPadding
}

const paddingClasses: Record<SurfaceCardPadding, string> = {
  none: '',
  default: 'p-4',
  compact: 'px-4 py-3',
}

/**
 * 所有单一表面容器的唯一外壳。
 *
 * 圆角、描边和阴影统一由 `.surface-card` 提供，业务侧只负责布局与溢出策略。
 */
export const SurfaceCardShell = forwardRef<HTMLElement, SurfaceCardShellProps>(
  function SurfaceCardShell(props, ref) {
    const { className, padding = 'none', ...rest } = props

    return (
      <section
        ref={ref}
        className={mergeClassNames(
          'surface-card isolate flex min-w-0 flex-col overflow-hidden',
          paddingClasses[padding],
          className,
        )}
        {...rest}
      />
    )
  },
)

export interface SurfaceCardHeaderProps extends ComponentProps<'header'> {
  /** 内容面向上嵌入标题条时为接缝预留空间 */
  readonly contentInset?: boolean
}

export function SurfaceCardHeader(props: SurfaceCardHeaderProps) {
  const { contentInset = false, className, ...rest } = props

  return (
    <header
      className={mergeClassNames(
        'flex h-11 shrink-0 items-center justify-between gap-3 bg-(--cf-surface-elevated) px-4',
        contentInset ? 'pb-2' : 'py-0',
        className,
      )}
      {...rest}
    />
  )
}

export interface SurfaceCardBodyProps extends ComponentProps<'div'> {
  /** 与标题条重叠 8px，形成内容面的圆角接缝 */
  readonly contentInset?: boolean
}

export function SurfaceCardBody(props: SurfaceCardBodyProps) {
  const { contentInset = false, className, ...rest } = props

  return (
    <div
      className={mergeClassNames(
        'min-h-0 flex-1 border-t border-(--cf-line) bg-card',
        contentInset
          ? 'relative z-10 -mt-2 rounded-t-(--radius-ui-lg) px-4 pb-4 pt-2 shadow-[0_1px_3px_rgb(0_0_0/0.06)]'
          : 'px-4 py-4',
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
  readonly headerClassName?: string
  /** 仅 `bare` 模式使用的内容面内边距 */
  readonly padding?: SurfaceCardPadding
}

/**
 * Dashboard 分区 / 图表的唯一表面。
 *
 * 浅灰标题条 + 白色内容面、12px 外圆角、1px 真实边框、极轻阴影；卡片内部不再套第二层卡片。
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
    padding = 'none',
    ...rest
  } = props

  if (bare) {
    return <SurfaceCardShell ref={ref} className={className} padding={padding} {...rest}>{children}</SurfaceCardShell>
  }

  return (
    <SurfaceCardShell ref={ref} className={className} {...rest}>
      <SurfaceCardHeader contentInset className={headerClassName}>
        <div className="flex min-w-0 items-center gap-2">
          {title !== undefined && (
            <h2 className="shrink-0 text-ui-sm font-medium text-muted-foreground">{title}</h2>
          )}
          {description !== undefined && (
            <p className="min-w-0 truncate text-ui-2xs text-muted-foreground">{description}</p>
          )}
        </div>
        {actions !== undefined && (
          <div className="flex shrink-0 items-center gap-2">
            {actions}
          </div>
        )}
      </SurfaceCardHeader>
      <SurfaceCardBody contentInset className={bodyClassName}>
        {children}
      </SurfaceCardBody>
    </SurfaceCardShell>
  )
})
