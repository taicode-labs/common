import type { CSSProperties, ComponentProps, ReactNode } from 'react'

import { SidebarInset, SidebarProvider } from '../../components/sidebar.js'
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
          <div className="@container/main flex min-w-0 flex-1 flex-col gap-2">{children}</div>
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
  const { sidebar, header, children, sidebarWidth = 60, headerHeight = 12, className } = props

  const style = {
    '--sidebar-width': `calc(var(--spacing) * ${sidebarWidth})`,
    '--header-height': `calc(var(--spacing) * ${headerHeight})`,
  } as CSSProperties

  return (
    <SidebarProvider style={style}>
      {sidebar}
      <SidebarInset className={mergeClassNames('min-w-0', className)}>
        {header}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="@container/main flex min-w-0 flex-1 flex-col gap-2">{children}</div>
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
  children: ReactNode
  /**
   * 渲染隐藏的假输入框，防止浏览器自动填充
   * 适用于包含表单的页面
   */
  antiAutoFill?: boolean
}

export function DashboardMain(props: ComponentProps<'div'>) {
  const { className, ...rest } = props

  return <div className={mergeClassNames('w-full min-w-0 px-4 lg:px-6', className)} {...rest} />
}

export function DashboardContent(props: DashboardContentProps) {
  const { title, description, back, toolbar, filters, children, antiAutoFill = false } = props

  return (
    <div className="flex min-w-0 flex-col gap-4 pb-4 md:gap-5">
      {/* 页头只承担「这一页是什么」：标题 + 一行说明 + 操作。导航交给面包屑，这里不再放返回入口 */}
      <div className="flex flex-col gap-2.5 border-b px-4 py-3 lg:px-6">
        {back}
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold leading-6 tracking-tight">{title}</h1>
            {description && (
              <p className="mt-0.5 line-clamp-2 text-[13px] leading-5 text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          {toolbar && <div className="flex min-h-8 shrink-0 items-center justify-end gap-2">{toolbar}</div>}
        </div>
        {filters && <div className="flex flex-col gap-2">{filters}</div>}
      </div>
      <DashboardMain className="space-y-4 md:space-y-5">{children}</DashboardMain>
      {antiAutoFill && (
        <>
          <input type="text" name="fake-username" autoComplete="off" tabIndex={-1} style={{ position: 'absolute', top: -1000, left: -1000 }} />
          <input type="password" name="fake-password" autoComplete="new-password" tabIndex={-1} style={{ position: 'absolute', top: -1000, left: -1000 }} />
        </>
      )}
    </div>
  )
}
