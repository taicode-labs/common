import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'

const messages = {
  'zh-CN': {
    showing_results: '显示 {start} 到 {end}，共 {total} 条',
    page_of: '第 {current} 页，共 {total} 页',
    previous: '上一页',
    next: '下一页',
  },
  'en-US': {
    showing_results: 'Showing {start} to {end} of {total}',
    page_of: 'Page {current} of {total}',
    previous: 'Previous',
    next: 'Next',
  },
}

export interface PaginationLabels {
  showingResults?: (start: number, end: number, total: number) => string
  previous?: string
  next?: string
  pageOf?: (current: number, total: number) => string
}

export interface PaginationProps {
  /** 当前页码（从 1 开始） */
  currentPage: number
  /** 每页数量 */
  pageSize: number
  /** 总数据量 */
  total: number
  /** 页码改变回调 */
  onPageChange: (page: number) => void
  /**
   * `compact` 是列表页默认的紧凑页脚；`full` 提供首尾页与页码跳转，
   * 适合独立的大表格页。
   */
  variant?: 'compact' | 'full'
  /** 文案覆盖；不传时使用组件自带语言包 */
  labels?: PaginationLabels
}

export function Pagination(props: PaginationProps) {
  const { currentPage, pageSize, total, onPageChange, variant = 'compact', labels } = props
  const t = useTranslate(messages)

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  if (total === 0) return null

  const start = (currentPage - 1) * pageSize + 1
  const end = Math.min(currentPage * pageSize, total)
  const showingResults = labels?.showingResults?.(start, end, total)
    ?? t('showing_results', { start, end, total })
  const previousLabel = labels?.previous ?? t('previous')
  const nextLabel = labels?.next ?? t('next')
  const pageOfLabel = labels?.pageOf?.(currentPage, totalPages)
    ?? t('page_of', { current: currentPage, total: totalPages })

  if (variant === 'compact') {
    return (
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-t border-(--cf-line-overlay) px-4">
        <div className="truncate text-ui-sm text-muted-foreground">{showingResults}</div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-ui-sm text-muted-foreground">{pageOfLabel}</span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={previousLabel}
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage <= 1}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={nextLabel}
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    )
  }

  const pages: Array<number | '...'> = []
  if (totalPages <= 7) {
    for (let page = 1; page <= totalPages; page += 1) pages.push(page)
  } else if (currentPage <= 4) {
    pages.push(1, 2, 3, 4, 5, '...', totalPages)
  } else if (currentPage >= totalPages - 3) {
    pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages)
  } else {
    pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages)
  }

  return (
    <div className="flex items-center justify-between gap-3 border-t border-(--cf-line-overlay) px-4 py-3">
      <div className="hidden flex-1 text-ui-sm text-muted-foreground lg:block">{showingResults}</div>
      <div className="flex w-full items-center justify-between gap-1 lg:hidden">
        <Button variant="outline" size="sm" className="shrink-0 px-2" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage === 1}>
          <ChevronLeft className="size-4" />
          {previousLabel}
        </Button>
        <div className="min-w-0 truncate px-1 text-center text-xs font-medium">{pageOfLabel}</div>
        <Button variant="outline" size="sm" className="shrink-0 px-2" onClick={() => onPageChange(currentPage + 1)} disabled={currentPage === totalPages}>
          {nextLabel}
          <ChevronRight className="size-4" />
        </Button>
      </div>
      <div className="hidden w-fit items-center gap-2 lg:flex">
        <Button variant="outline" size="icon-sm" onClick={() => onPageChange(1)} disabled={currentPage === 1} aria-label={previousLabel}>
          <ChevronsLeft />
        </Button>
        <Button variant="outline" size="icon-sm" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage === 1} aria-label={previousLabel}>
          <ChevronLeft />
        </Button>
        <div className="flex items-center gap-1">
          {pages.map((page, index) => page === '...'
            ? <span key={`ellipsis-${index}`} className="flex size-8 items-center justify-center text-muted-foreground">{page}</span>
            : (
              <Button
                key={`page-${page}`}
                variant={page === currentPage ? 'default' : 'outline'}
                size="icon-sm"
                onClick={() => onPageChange(page)}
              >
                {page}
              </Button>
            ))}
        </div>
        <Button variant="outline" size="icon-sm" onClick={() => onPageChange(currentPage + 1)} disabled={currentPage === totalPages} aria-label={nextLabel}>
          <ChevronRight />
        </Button>
        <Button variant="outline" size="icon-sm" onClick={() => onPageChange(totalPages)} disabled={currentPage === totalPages} aria-label={nextLabel}>
          <ChevronsRight />
        </Button>
      </div>
    </div>
  )
}
