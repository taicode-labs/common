import type { ReactNode } from 'react'

import { SidebarTrigger } from '../../ui/sidebar.js'

export interface ManageHeaderProps {
  /** 通常放 `RouteBreadcrumb`；左侧自适应宽度并在放不下时截断 */
  breadcrumb: ReactNode
  /** 右侧操作区：搜索、用户搜索、消息中心、切换器等 */
  actions?: ReactNode
  /** 左侧前导，默认 `<SidebarTrigger />` */
  leading?: ReactNode
}

/**
 * 顶栏外壳。
 *
 * 只负责布局与吸顶：面包屑、右侧操作区都由调用方传进来，组件自身不发请求、
 * 不读路由、也不持有任何状态。高度、内边距与吸顶行为由 common 固定，业务侧
 * 没有覆盖入口，避免各仓顶栏在视觉上漂移。
 *
 * 默认前导是 `SidebarTrigger`，因此默认用法需要渲染在 `SidebarProvider` 内；
 * 传入自己的 `leading` 时不依赖侧栏上下文。
 */
export function ManageHeader(props: ManageHeaderProps) {
  const { breadcrumb, actions, leading } = props

  return (
    <header className="sticky top-0 z-10 flex h-(--layout-header-height) shrink-0 items-center gap-2 border-b border-border bg-background/95 px-4 backdrop-blur lg:px-6">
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
