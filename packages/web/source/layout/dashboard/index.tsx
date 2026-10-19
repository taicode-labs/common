import type { CSSProperties, ComponentProps, ReactNode } from 'react'
import { ArrowLeftIcon, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RefreshCwIcon, RotateCcwIcon, SearchIcon } from 'lucide-react'

import { Button } from '../../components/button.js'
import { SidebarInset, SidebarProvider } from '../../components/sidebar.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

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

export interface DashboardBackButtonProps {
  label?: string
  context?: string
  onClick: () => void
}

export function DashboardBackButton(props: DashboardBackButtonProps) {
  const { label = 'Back', context, onClick } = props

  return (
    <div className="flex min-h-9 min-w-0 items-center gap-2">
      <Button variant="ghost" size="sm" onClick={onClick} className="-ml-2 shrink-0 gap-1.5 px-2">
        <ArrowLeftIcon className="size-4" />
        <span>{label}</span>
      </Button>
      {context && <span className="truncate text-sm text-muted-foreground">{context}</span>}
    </div>
  )
}

export interface DashboardRefreshButtonProps {
  onClick: () => void
  loading?: boolean
  label?: string
}

export function DashboardRefreshButton(props: DashboardRefreshButtonProps) {
  const { onClick, loading = false, label = 'Refresh' } = props
  return <Button variant="outline" size="icon" className="size-9" onClick={onClick} disabled={loading} aria-label={label} title={label}><RefreshCwIcon className={loading ? 'size-4 animate-spin' : 'size-4'} /></Button>
}

export interface DashboardResetButtonProps {
  onClick: () => void
  label?: string
}

export function DashboardResetButton(props: DashboardResetButtonProps) {
  const { onClick, label = 'Reset' } = props
  return <Button onClick={onClick} variant="outline" size="icon" className="size-9" aria-label={label} title={label}><RotateCcwIcon className="size-4" /></Button>
}

export interface DashboardFilterActionsProps {
  onApply: () => void
  onReset: () => void
  onRefresh?: () => void
  loading?: boolean
  applyLabel?: string
  resetLabel?: string
  refreshLabel?: string
}

export function DashboardFilterActions(props: DashboardFilterActionsProps) {
  const { onApply, onReset, onRefresh, loading = false, applyLabel = 'Filter', resetLabel = 'Reset', refreshLabel = 'Refresh' } = props
  return <div className="flex shrink-0 items-center gap-2"><Button onClick={onApply} className="h-9"><SearchIcon className="size-4" />{applyLabel}</Button><DashboardResetButton onClick={onReset} label={resetLabel} />{onRefresh && <DashboardRefreshButton onClick={onRefresh} loading={loading} label={refreshLabel} />}</div>
}

export interface DashboardPaginationProps {
  currentPage: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  labels?: {
    showingResults?: (start: number, end: number, total: number) => string
    previous?: string
    next?: string
    pageOf?: (current: number, total: number) => string
  }
}

export function DashboardPagination(props: DashboardPaginationProps) {
  const { currentPage, pageSize, total, onPageChange, labels } = props
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const pages: (number | string)[] = []

  if (totalPages <= 7) {
    for (let page = 1; page <= totalPages; page++) pages.push(page)
  } else if (currentPage <= 4) {
    pages.push(1, 2, 3, 4, 5, '...', totalPages)
  } else if (currentPage >= totalPages - 3) {
    pages.push(1, '...')
    for (let page = totalPages - 4; page <= totalPages; page++) pages.push(page)
  } else {
    pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages)
  }

  if (total === 0) return null

  const start = (currentPage - 1) * pageSize + 1
  const end = Math.min(currentPage * pageSize, total)
  const previous = labels?.previous ?? 'Previous'
  const next = labels?.next ?? 'Next'

  return (
    <div className="flex items-center justify-between px-4">
      <div className="hidden flex-1 text-sm text-muted-foreground lg:flex">{labels?.showingResults?.(start, end, total) ?? `Showing ${start} to ${end} of ${total} results`}</div>
      <div className="flex w-full items-center justify-between gap-1 lg:hidden">
        <Button variant="outline" size="sm" className="shrink-0 px-2" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage === 1}><ChevronLeft className="size-4" />{previous}</Button>
        <div className="min-w-0 truncate px-1 text-center text-xs font-medium">{labels?.pageOf?.(currentPage, totalPages) ?? `Page ${currentPage} of ${totalPages}`}</div>
        <Button variant="outline" size="sm" className="shrink-0 px-2" onClick={() => onPageChange(currentPage + 1)} disabled={currentPage === totalPages}>{next}<ChevronRight className="size-4" /></Button>
      </div>
      <div className="hidden w-full items-center gap-2 lg:flex lg:w-fit">
        <Button variant="outline" className="size-8 p-0" onClick={() => onPageChange(1)} disabled={currentPage === 1}><span className="sr-only">Go to first page</span><ChevronsLeft className="size-4" /></Button>
        <Button variant="outline" className="size-8 p-0" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage === 1}><span className="sr-only">Go to previous page</span><ChevronLeft className="size-4" /></Button>
        <div className="flex items-center gap-1">{pages.map((page, index) => typeof page === 'number' ? <Button key={`page-${page}`} variant={page === currentPage ? 'default' : 'outline'} className="size-8 p-0" onClick={() => onPageChange(page)}>{page}</Button> : <span key={`ellipsis-${index}`} className="flex size-8 items-center justify-center text-muted-foreground">{page}</span>)}</div>
        <Button variant="outline" className="size-8 p-0" onClick={() => onPageChange(currentPage + 1)} disabled={currentPage === totalPages}><span className="sr-only">Go to next page</span><ChevronRight className="size-4" /></Button>
        <Button variant="outline" className="size-8 p-0" onClick={() => onPageChange(totalPages)} disabled={currentPage === totalPages}><span className="sr-only">Go to last page</span><ChevronsRight className="size-4" /></Button>
      </div>
    </div>
  )
}
