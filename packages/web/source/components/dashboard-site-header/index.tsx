import type { ReactNode } from 'react'

import { SidebarTrigger } from '../../ui/sidebar.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

/** 头部高度档位：跟随 `--layout-header-height`，或固定 48px */
export type DashboardSiteHeaderHeight = 'layout' | 'h-12'

export interface DashboardSiteHeaderProps {
  /** 通常放 `DashboardBreadcrumb`；左侧自适应宽度并在放不下时截断 */
  breadcrumb: ReactNode
  /** 右侧操作区：搜索、用户搜索、消息中心、切换器等 */
  actions?: ReactNode
  /** 左侧前导，默认 `<SidebarTrigger />` */
  leading?: ReactNode
  /**
   * 'layout' 用 `--layout-header-height`（account / notice），
   * 'h-12' 用固定 48px（expense / release / observai）
   */
  height?: DashboardSiteHeaderHeight
  /** 默认 true；expense 的头部不吸顶时用 false */
  sticky?: boolean
  /**
   * 追加到 `<header>` 的 class。
   *
   * 各仓左右内边距不完全一致（`px-4` vs `lg:px-6`），这里不硬编码大屏值，
   * 用 `className="md:px-6"` 之类按调用方需要覆盖即可。
   */
  className?: string
}

/**
 * 顶栏外壳。
 *
 * 只负责布局与吸顶：面包屑、右侧操作区都由调用方传进来，组件自身不发请求、
 * 不读路由、也不持有任何状态。
 *
 * 默认前导是 `SidebarTrigger`，因此默认用法需要渲染在 `SidebarProvider` 内；
 * 传入自己的 `leading` 时不依赖侧栏上下文。
 */
export function DashboardSiteHeader(props: DashboardSiteHeaderProps) {
  const {
    breadcrumb,
    actions,
    leading,
    height = 'layout',
    sticky = true,
    className,
  } = props

  return (
    <header
      className={mergeClassNames(
        'flex shrink-0 items-center gap-2 border-b border-border px-4',
        height === 'layout' ? 'h-(--layout-header-height)' : 'h-12',
        sticky && 'sticky top-0 z-10 bg-background/95 backdrop-blur',
        className,
      )}
    >
      {leading ?? <SidebarTrigger className="-ml-1 shrink-0" />}
      <div className="flex min-w-0 flex-1 items-center">
        {breadcrumb}
      </div>
      {actions !== undefined && (
        <div className="flex shrink-0 items-center gap-1">
          {actions}
        </div>
      )}
    </header>
  )
}
