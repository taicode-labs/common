import { forwardRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { SurfaceCardHeaderContent } from './header-content.js'
import { SurfaceCardBody, SurfaceCardHeader, SurfaceCardShell } from './primitives.js'
import type { SurfaceCardPadding } from './primitives.js'

export { CollapsibleSurface } from './collapsible.js'
export type { CollapsibleSurfaceProps } from './collapsible.js'
export { SurfaceCardBody, SurfaceCardHeader, SurfaceCardShell } from './primitives.js'
export type {
  SurfaceCardBodyProps,
  SurfaceCardHeaderProps,
  SurfaceCardPadding,
  SurfaceCardShellProps,
} from './primitives.js'

export interface SurfaceCardProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** 卡片标题，只写「这一块是什么」 */
  readonly title?: ReactNode
  /** 口径说明，跟在标题后面，不单独占一行 */
  readonly description?: ReactNode
  /**
   * 卡片工具条：搜索、筛选等随内容一起变化的控件，放在标题条里，不另起一条伪 head。
   */
  readonly toolbar?: ReactNode
  /** 右上角操作区：嵌入标题条；按钮尺寸由 `surface-card-header` 槽位统一收紧 */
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
 * 图表与普通分区直接使用本组件，不再保留只做属性转发的专用卡片壳。
 */
export const SurfaceCard = forwardRef<HTMLElement, SurfaceCardProps>(function SurfaceCard(props, ref) {
  const {
    title,
    description,
    toolbar,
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

  const hasHeader = title !== undefined
    || description !== undefined
    || toolbar !== undefined
    || actions !== undefined

  return (
    <SurfaceCardShell ref={ref} className={className} {...rest}>
      {hasHeader && (
        <SurfaceCardHeader contentInset className={headerClassName}>
          <SurfaceCardHeaderContent
            title={title}
            description={description}
            toolbar={toolbar}
            actions={actions}
          />
        </SurfaceCardHeader>
      )}
      <SurfaceCardBody contentInset={hasHeader} className={bodyClassName}>
        {children}
      </SurfaceCardBody>
    </SurfaceCardShell>
  )
})
