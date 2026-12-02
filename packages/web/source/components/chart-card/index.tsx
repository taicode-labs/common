import type { ComponentProps, ReactNode } from 'react'

import { SurfaceCard } from '../surface-card/index.js'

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
    <SurfaceCard
      title={title}
      description={description}
      actions={actions}
      bodyOverlay
      className={className}
      bodyClassName={bodyClassName}
      {...rest}
    >
      {children}
    </SurfaceCard>
  )
}
