import { forwardRef } from 'react'
import type { ComponentProps } from 'react'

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
      data-slot="surface-card-header"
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
      data-slot="surface-card-body"
      className={mergeClassNames(
        'min-h-0 flex-1 border-t border-(--cf-line) bg-card',
        contentInset
          ? 'relative z-10 -mt-2 rounded-t-(--radius-ui-lg) px-4 pb-4 pt-4 shadow-[0_1px_3px_rgb(0_0_0/0.06)]'
          : 'px-4 py-4',
        className,
      )}
      {...rest}
    />
  )
}
