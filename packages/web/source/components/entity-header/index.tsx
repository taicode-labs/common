import type { ComponentProps, ReactNode } from 'react'

import { Badge } from '../../ui/badge.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { SurfaceCard } from '../surface-card/index.js'

export interface EntityHeaderBadge {
  readonly label: ReactNode
  readonly variant?: ComponentProps<typeof Badge>['variant']
  readonly icon?: ReactNode
  readonly dot?: boolean
}

export interface EntityHeaderItem {
  readonly key?: string
  readonly label: ReactNode
  readonly value: ReactNode
  readonly title?: string
  readonly valueClassName?: string
}

export interface EntityHeaderProps extends Omit<ComponentProps<'section'>, 'children' | 'title'> {
  readonly visual: ReactNode
  readonly title: ReactNode
  readonly badge?: EntityHeaderBadge
  /**
   * 与标题、状态同行的附加身份信息，例如复制 ID、账号或简短描述。
   * 可能被截断的内容请自行设置 `min-w-0 shrink truncate`。
   */
  readonly secondary?: ReactNode
  readonly items?: readonly EntityHeaderItem[]
}

function detailListClassName(itemCount: number): string {
  const columns = itemCount === 1
    ? 'grid-cols-1'
    : itemCount === 2
      ? 'grid-cols-2'
      : itemCount === 3
        ? 'grid-cols-2 @4xl:grid-cols-3'
        : 'grid-cols-2 @4xl:grid-cols-4'

  return mergeClassNames(
    'grid min-w-0 gap-px overflow-hidden border-t border-(--cf-line) bg-(--cf-line)',
    columns,
  )
}

function detailItemClassName(index: number, itemCount: number): string {
  const hasOddTail = itemCount > 1 && itemCount % 2 === 1 && index === itemCount - 1

  return mergeClassNames(
    'min-w-0 bg-(--cf-surface-elevated) px-4 py-2.5',
    hasOddTail && 'col-span-2 @4xl:col-span-1',
  )
}

function textTitle(value: ReactNode): string | undefined {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : undefined
}

/**
 * 详情页顶部的实体概览卡。
 *
 * 身份信息保持单行，标题可截断，状态与附加信息不收缩；元数据位于卡片底部的
 * 紧凑读数带，窄容器两列、宽容器按字段数展开为一到四列。组件不绑定实体类型，
 * 头像、状态和复制 ID 等都由调用方通过 ReactNode 组合。
 */
export function EntityHeader(props: EntityHeaderProps) {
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
    <SurfaceCard
      bare
      data-slot="entity-header"
      className={mergeClassNames('@container', className)}
      {...rest}
    >
      <div className="flex min-h-14 min-w-0 items-center gap-2.5 px-3.5 py-2.5 @2xl:px-4">
        <div
          data-slot="entity-header-visual"
          className="flex size-(--control-sm) shrink-0 items-center justify-center rounded-(--radius-ui-sm) bg-(--cf-surface-elevated) text-ui-sm font-semibold text-foreground ring-1 ring-border"
        >
          {visual}
        </div>

        <div
          data-slot="entity-header-body"
          className="flex min-w-0 flex-1 items-center gap-2"
        >
          <h1
            data-slot="entity-header-title"
            className="min-w-0 shrink truncate text-ui-md font-semibold text-foreground"
            title={textTitle(title)}
          >
            {title}
          </h1>

          {badge !== undefined && (
            <Badge variant={badge.variant} className="shrink-0">
              {badge.dot === true && (
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              )}
              {badge.icon}
              {badge.label}
            </Badge>
          )}

          {secondary !== undefined && (
            <div
              data-slot="entity-header-secondary"
              className="contents text-ui-xs text-muted-foreground"
            >
              {secondary}
            </div>
          )}
        </div>
      </div>

      {items.length > 0 && (
        <dl
          data-slot="entity-header-details"
          className={detailListClassName(items.length)}
        >
          {items.map((item, index) => {
            const title = item.title ?? textTitle(item.value)

            return (
              <div
                key={item.key ?? index}
                data-slot="entity-header-detail"
                className={detailItemClassName(index, items.length)}
              >
                <dt className="truncate text-ui-xs text-muted-foreground" title={textTitle(item.label)}>
                  {item.label}
                </dt>
                <dd
                  className={mergeClassNames(
                    'mt-0.5 truncate text-ui-xs font-medium text-foreground',
                    item.valueClassName,
                  )}
                  title={title}
                >
                  {item.value}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
    </SurfaceCard>
  )
}
