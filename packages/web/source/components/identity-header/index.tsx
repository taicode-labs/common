import type { ComponentProps, ReactNode } from 'react'

import { Badge } from '../../ui/badge.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface IdentityHeaderBadge {
  readonly label: ReactNode
  readonly variant?: ComponentProps<typeof Badge>['variant']
  readonly dot?: boolean
}

export interface IdentityHeaderItem {
  readonly key?: string
  readonly label: ReactNode
  readonly value: ReactNode
  readonly title?: string
  readonly valueClassName?: string
}

export interface IdentityHeaderProps extends Omit<ComponentProps<'div'>, 'children' | 'title'> {
  readonly visual: ReactNode
  readonly title: ReactNode
  readonly badge?: IdentityHeaderBadge
  readonly secondary?: ReactNode
  readonly items?: readonly IdentityHeaderItem[]
}

function detailListClassName(itemCount: number): string {
  return mergeClassNames(
    'grid min-w-0 gap-px overflow-hidden bg-(--cf-line)',
    itemCount === 1 ? 'grid-cols-1' : 'grid-cols-2',
    '@4xl:flex @4xl:flex-1 @4xl:items-center @4xl:justify-end @4xl:gap-0 @4xl:overflow-visible @4xl:bg-transparent',
  )
}

function detailItemClassName(index: number, itemCount: number): string {
  const hasOddTail = itemCount > 1 && itemCount % 2 === 1 && index === itemCount - 1
  const isFirst = index === 0
  const isLast = index === itemCount - 1

  const mobilePadding = itemCount === 1 || hasOddTail
    ? 'px-0'
    : index % 2 === 0
      ? 'pl-0 pr-3'
      : 'pl-3 pr-0'

  const desktopPadding = itemCount === 1
    ? '@4xl:px-0'
    : isFirst
      ? '@4xl:pl-0 @4xl:pr-4'
      : isLast
        ? '@4xl:pl-4 @4xl:pr-0'
        : '@4xl:px-4'

  return mergeClassNames(
    'min-w-0 bg-background py-2.5 @4xl:border-l @4xl:border-(--cf-line) @4xl:bg-transparent @4xl:py-0',
    mobilePadding,
    desktopPadding,
    hasOddTail && 'col-span-2 @4xl:col-span-1',
    isFirst && '@4xl:border-l-0',
  )
}

/**
 * 详情页顶部的实体身份条。
 *
 * 身份区在窄容器内优先保证标题与状态对齐；元数据默认形成 2 列细线网格，
 * 容器达到 56rem 后切换为横向分隔。组件不绑定实体类型，状态、复制 ID、
 * 描述和交互值都由调用方通过 ReactNode 组合。
 */
export function IdentityHeader(props: IdentityHeaderProps) {
  const {
    visual,
    title,
    badge,
    secondary,
    items = [],
    className,
    ...rest
  } = props

  return (
    <div
      data-slot="identity-header"
      className={mergeClassNames(
        '@container min-w-0 border-b border-(--cf-line) pb-4 pt-1',
        className,
      )}
      {...rest}
    >
      <div className="flex flex-col gap-4 @4xl:flex-row @4xl:items-center @4xl:justify-between @4xl:gap-7">
        <div className="flex w-full min-w-0 items-center gap-3 @4xl:w-auto @4xl:min-w-48 @4xl:flex-none">
          <div
            data-slot="identity-header-visual"
            className="flex size-9 shrink-0 items-center justify-center rounded-md bg-(--cf-surface-elevated) text-ui-md font-semibold text-foreground ring-1 ring-border"
          >
            {visual}
          </div>

          <div className="min-w-0 flex-1" data-slot="identity-header-body">
            <div className="flex min-w-0 items-center justify-between gap-2 @4xl:justify-start">
              <h1
                data-slot="identity-header-title"
                className="min-w-0 truncate text-ui-lg font-semibold"
              >
                {title}
              </h1>
              {badge !== undefined && (
                <Badge variant={badge.variant} className="h-5 px-2 text-ui-2xs">
                  {badge.dot === true && (
                    <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                  )}
                  {badge.label}
                </Badge>
              )}
            </div>

            {secondary !== undefined && (
              <div
                data-slot="identity-header-secondary"
                className="mt-1 flex min-w-0 items-center gap-1 text-ui-2xs text-muted-foreground"
              >
                {secondary}
              </div>
            )}
          </div>
        </div>

        {items.length > 0 && (
          <dl
            data-slot="identity-header-details"
            className={detailListClassName(items.length)}
          >
            {items.map((item, index) => (
              <div
                key={item.key ?? index}
                data-slot="identity-header-detail"
                className={detailItemClassName(index, items.length)}
              >
                <dt className="truncate text-ui-2xs text-muted-foreground">
                  {item.label}
                </dt>
                <dd
                  className={mergeClassNames(
                    'mt-0.5 truncate text-ui-xs text-foreground',
                    item.valueClassName,
                  )}
                  title={item.title}
                >
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  )
}
