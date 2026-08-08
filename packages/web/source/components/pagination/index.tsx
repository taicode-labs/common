import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'

import { Button } from '../../components/ui/button.js'

interface PaginationProps {
  /**
   * 当前页码（从1开始）
   */
  currentPage: number
  /**
   * 每页数量
   */
  pageSize: number
  /**
   * 总数据量
   */
  total: number
  /**
   * 页码改变回调
   */
  onPageChange: (page: number) => void
  /**
   * 每页数量改变回调（可选）
   */
  onPageSizeChange?: (pageSize: number) => void
  /**
   * 文案（可选，用于 i18n 覆盖）
   */
  labels?: {
    showingResults?: (start: number, end: number, total: number) => string
    previous?: string
    next?: string
    pageOf?: (current: number, total: number) => string
  }
}

export function Pagination(props: PaginationProps) {
  const {
    currentPage,
    pageSize,
    total,
    onPageChange,
    labels,
  } = props

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const getPageNumbers = () => {
    const pages: (number | string)[] = []
    const maxVisible = 7

    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i)
      }
    } else {
      if (currentPage <= 4) {
        for (let i = 1; i <= 5; i++) {
          pages.push(i)
        }
        pages.push('...')
        pages.push(totalPages)
      } else if (currentPage >= totalPages - 3) {
        pages.push(1)
        pages.push('...')
        for (let i = totalPages - 4; i <= totalPages; i++) {
          pages.push(i)
        }
      } else {
        pages.push(1)
        pages.push('...')
        for (let i = currentPage - 1; i <= currentPage + 1; i++) {
          pages.push(i)
        }
        pages.push('...')
        pages.push(totalPages)
      }
    }

    return pages
  }

  const pageNumbers = getPageNumbers()

  const handleFirst = () => {
    onPageChange(1)
  }

  const handlePrevious = () => {
    if (currentPage > 1) {
      onPageChange(currentPage - 1)
    }
  }

  const handleNext = () => {
    if (currentPage < totalPages) {
      onPageChange(currentPage + 1)
    }
  }

  const handleLast = () => {
    onPageChange(totalPages)
  }

  const handlePageClick = (page: number | string) => {
    if (typeof page === 'number') {
      onPageChange(page)
    }
  }

  const startIndex = (currentPage - 1) * pageSize + 1
  const endIndex = Math.min(currentPage * pageSize, total)

  if (total === 0) {
    return null
  }

  const showingResults = labels?.showingResults
    ? labels.showingResults(startIndex, endIndex, total)
    : `Showing ${startIndex} to ${endIndex} of ${total} results`
  const previousLabel = labels?.previous ?? 'Previous'
  const nextLabel = labels?.next ?? 'Next'
  const pageOfLabel = labels?.pageOf
    ? labels.pageOf(currentPage, totalPages)
    : `Page ${currentPage} of ${totalPages}`

  return (
    <div className="flex items-center justify-between px-4">
      <div className="text-muted-foreground hidden flex-1 text-sm lg:flex">
        {showingResults}
      </div>

      <div className="flex w-full items-center justify-between gap-1 lg:hidden">
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 px-2"
          onClick={handlePrevious}
          disabled={currentPage === 1}
        >
          <ChevronLeft className="h-4 w-4" />
          {previousLabel}
        </Button>
        <div className="min-w-0 truncate px-1 text-center text-xs font-medium">
          {pageOfLabel}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 px-2"
          onClick={handleNext}
          disabled={currentPage === totalPages}
        >
          {nextLabel}
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="hidden w-full items-center gap-2 lg:flex lg:w-fit">
        <Button
          variant="outline"
          className="size-8 p-0"
          onClick={handleFirst}
          disabled={currentPage === 1}
        >
          <span className="sr-only">Go to first page</span>
          <ChevronsLeft className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          className="size-8 p-0"
          onClick={handlePrevious}
          disabled={currentPage === 1}
        >
          <span className="sr-only">Go to previous page</span>
          <ChevronLeft className="h-4 w-4" />
        </Button>

        <div className="flex items-center gap-1">
          {pageNumbers.map((page, index) =>
            typeof page === 'number' ? (
              <Button
                key={`page-${page}`}
                variant={page === currentPage ? 'default' : 'outline'}
                className="size-8 p-0"
                onClick={() => handlePageClick(page)}
              >
                {page}
              </Button>
            ) : (
              <span key={`ellipsis-${index}`} className="flex size-8 items-center justify-center text-muted-foreground">
                {page}
              </span>
            )
          )}
        </div>

        <Button
          variant="outline"
          className="size-8 p-0"
          onClick={handleNext}
          disabled={currentPage === totalPages}
        >
          <span className="sr-only">Go to next page</span>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          className="size-8 p-0"
          onClick={handleLast}
          disabled={currentPage === totalPages}
        >
          <span className="sr-only">Go to last page</span>
          <ChevronsRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
