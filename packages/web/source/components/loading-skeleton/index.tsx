import type { ComponentProps } from 'react'

import { Skeleton } from '../../ui/skeleton.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

interface SkeletonRegionProps extends ComponentProps<'div'> {
  /** 屏幕阅读器读到的加载说明；视觉上不显示 */
  readonly label?: string
}

/** 所有骨架屏共用的无障碍外壳：状态区 + 屏幕阅读器文案 */
function SkeletonRegion(props: SkeletonRegionProps) {
  const { label = 'Loading', className, children, ...rest } = props
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={mergeClassNames('w-full min-w-0', className)}
      {...rest}
    >
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

export interface SkeletonTextProps extends ComponentProps<'div'> {
  readonly lines?: number
  readonly label?: string
}

/** 段落骨架：用不同宽度模拟自然文本，避免每条都等长显得机械 */
export function SkeletonText(props: SkeletonTextProps) {
  const { lines = 3, className, label, ...rest } = props
  return (
    <SkeletonRegion label={label} className={mergeClassNames('space-y-2', className)} {...rest}>
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={index === lines - 1 ? 'h-3 w-2/3' : 'h-3 w-full'}
        />
      ))}
    </SkeletonRegion>
  )
}

export interface SkeletonTableProps extends ComponentProps<'div'> {
  readonly rows?: number
  readonly columns?: number
  readonly label?: string
}

/** 列表页骨架：和 DataTable 的列高、内边距保持一致 */
export function SkeletonTable(props: SkeletonTableProps) {
  const { rows = 6, columns = 5, className, label, ...rest } = props
  return (
    <SkeletonRegion label={label} className={className} {...rest}>
      <div className="surface-card overflow-hidden">
        <div className="flex items-center gap-4 border-b border-border px-3 py-2.5">
          {Array.from({ length: columns }).map((_, index) => (
            <Skeleton key={index} className="h-3 flex-1" />
          ))}
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: rows }).map((_, rowIndex) => (
            <div key={rowIndex} className="flex h-11 items-center gap-4 px-3">
              {Array.from({ length: columns }).map((_, columnIndex) => (
                <Skeleton
                  key={columnIndex}
                  className={mergeClassNames(
                    'h-3 flex-1',
                    columnIndex === columns - 1 ? 'max-w-16' : '',
                  )}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  )
}

export interface SkeletonCardsProps extends ComponentProps<'div'> {
  readonly count?: number
  readonly label?: string
}

/** 卡片网格骨架：系统配置、概览类页面共用 */
export function SkeletonCards(props: SkeletonCardsProps) {
  const { count = 3, className, label, ...rest } = props
  return (
    <SkeletonRegion
      label={label}
      className={mergeClassNames('grid gap-4 md:grid-cols-2 lg:grid-cols-3', className)}
      {...rest}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="surface-card space-y-4 p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-8 rounded-md" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-44 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-8 w-full" />
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-8 w-16" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  )
}

export interface SkeletonListProps extends ComponentProps<'div'> {
  readonly rows?: number
  readonly label?: string
}

/** 行列表骨架：消息中心、下拉候选、最近记录共用 */
export function SkeletonList(props: SkeletonListProps) {
  const { rows = 5, className, label, ...rest } = props
  return (
    <SkeletonRegion label={label} className={className} {...rest}>
      <div className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="flex items-center gap-3 px-3 py-3">
            <Skeleton className="size-2 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  )
}

export interface SkeletonDetailProps extends ComponentProps<'div'> {
  readonly blocks?: number
  readonly label?: string
}

/** 详情面板骨架：标题 + 若干段正文 + 元信息行 */
export function SkeletonDetail(props: SkeletonDetailProps) {
  const { blocks = 3, className, label, ...rest } = props
  return (
    <SkeletonRegion label={label} className={mergeClassNames('space-y-4', className)} {...rest}>
      <Skeleton className="h-5 w-48 max-w-full" />
      {Array.from({ length: blocks }).map((_, index) => (
        <div key={index} className="space-y-2 rounded-(--radius-ui-md) bg-(--cf-surface-recessed) p-4">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
          {index === 0 && <Skeleton className="h-3 w-3/5" />}
        </div>
      ))}
      <Skeleton className="h-3 w-64 max-w-full" />
    </SkeletonRegion>
  )
}

/** 单行骨架：局部刷新、按钮旁的小占位 */
export function SkeletonInline(props: ComponentProps<'div'>) {
  const { className, ...rest } = props
  return <Skeleton className={mergeClassNames('h-3 w-24', className)} aria-hidden="true" {...rest} />
}
