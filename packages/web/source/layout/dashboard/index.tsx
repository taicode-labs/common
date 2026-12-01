import type { CSSProperties, ComponentProps, ReactNode } from 'react'

import { SidebarInset, SidebarProvider } from '../../ui/sidebar.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export { Pagination as DashboardPagination } from '../../components/pagination/index.js'
export type { PaginationProps as DashboardPaginationProps } from '../../components/pagination/index.js'

export interface DashboardLayoutProps {
  sidebar?: ReactNode
  header?: ReactNode
  children: ReactNode
}

export function DashboardLayout(props: DashboardLayoutProps) {
  const { sidebar, header, children } = props

  return (
    <>
      {sidebar}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {header}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="@container/main flex min-w-0 flex-1 flex-col">{children}</div>
        </div>
      </div>
    </>
  )
}

export interface DashboardShellProps {
  sidebar: ReactNode
  header?: ReactNode
  children: ReactNode
  sidebarWidth?: number
  headerHeight?: number
  className?: string
}

/**
 * DashboardShell — 带 SidebarProvider 的完整 Dashboard 布局壳
 * 包含响应式侧边栏 + 内容区，开箱即用
 */
export function DashboardShell(props: DashboardShellProps) {
  const { sidebar, header, children, sidebarWidth, headerHeight, className } = props

  const style = {
    '--sidebar-width': sidebarWidth === undefined
      ? 'var(--layout-sidebar-width)'
      : `calc(var(--spacing) * ${sidebarWidth})`,
    '--header-height': headerHeight === undefined
      ? 'var(--layout-header-height)'
      : `calc(var(--spacing) * ${headerHeight})`,
  } as CSSProperties

  return (
    <SidebarProvider style={style}>
      {sidebar}
      <SidebarInset className={mergeClassNames('min-w-0 bg-background', className)}>
        {header}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="@container/main flex min-w-0 flex-1 flex-col">{children}</div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

export interface DashboardContentProps {
  title: ReactNode
  description?: ReactNode
  /**
   * @deprecated 页头的返回入口与面包屑重复，新页面不要再传。保留字段仅为兼容存量调用。
   */
  back?: ReactNode
  toolbar?: ReactNode
  filters?: ReactNode
  /**
   * 页面二级导航，例如分区 tab。与 Cloudflare 一致，它和筛选、页面动作
   * 共用内容区顶部的一行，而不是单独占据一条带底边线的导航带。
   */
  navigation?: ReactNode
  /**
   * 二级导航的层级位置。
   *
   * - `inline`（默认）：与筛选、页面动作共用一行，适合筛选就是页面主操作的小型页；
   * - `above`：单独占一行并带下边框，适合「分区 tab 与筛选属于不同层级」的页面。
   */
  navigationPosition?: 'inline' | 'above'
  children: ReactNode
  /**
   * 渲染隐藏的假输入框，防止浏览器自动填充
   * 适用于包含表单的页面
   */
  antiAutoFill?: boolean
}

export function DashboardMain(props: ComponentProps<'div'>) {
  const { className, ...rest } = props

  return (
    <div
      className={mergeClassNames(
        'w-full min-w-0 px-(--layout-page-gutter) sm:px-(--layout-page-gutter-md)',
        className,
      )}
      {...rest}
    />
  )
}

export function DashboardContent(props: DashboardContentProps) {
  const {
    title,
    back,
    toolbar,
    filters,
    navigation,
    navigationPosition = 'inline',
    children,
    antiAutoFill = false,
  } = props

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6">
      {/*
       * 页面身份已经由顶栏面包屑表达，这里不再重复一个同名的特大标题。
       * 页头只保留筛选条和页面级操作，并让它们共用一行，首屏直接进入内容。
       */}
      <h1 className="sr-only">{title}</h1>
      <div className="flex w-full flex-col gap-2 px-(--layout-page-gutter) pt-2.5 sm:px-(--layout-page-gutter-md)">
        {back}
        {navigation !== undefined && navigationPosition === 'above' && (
          <div className="flex min-w-0 items-center overflow-x-auto overflow-y-hidden border-b border-(--cf-line-overlay) pb-2">
            {navigation}
          </div>
        )}
        {(navigation !== undefined || filters !== undefined || toolbar !== undefined) && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 lg:flex-nowrap">
            {filters && <div className="min-w-0">{filters}</div>}
            {navigation !== undefined && navigationPosition === 'inline' && (
              <div className="flex min-w-0 shrink-0 items-center overflow-x-auto overflow-y-hidden">
                {navigation}
              </div>
            )}
            {toolbar && <div className="ml-auto flex shrink-0 flex-nowrap items-center justify-end gap-2">{toolbar}</div>}
          </div>
        )}
      </div>
      <DashboardMain className="space-y-(--layout-content-gap) pt-(--layout-content-gap)">{children}</DashboardMain>
      {antiAutoFill && (
        <>
          <input type="text" name="fake-username" autoComplete="off" tabIndex={-1} style={{ position: 'absolute', top: -1000, left: -1000 }} />
          <input type="password" name="fake-password" autoComplete="new-password" tabIndex={-1} style={{ position: 'absolute', top: -1000, left: -1000 }} />
        </>
      )}
    </div>
  )
}
