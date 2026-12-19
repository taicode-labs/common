import type { ComponentProps, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export type DescriptionListColumns = 1 | 2 | 3
export type DescriptionListSpan = 1 | 2 | 3 | 'full'

export interface DescriptionListItem {
  readonly key: string
  readonly label: ReactNode
  readonly value: ReactNode
  readonly title?: string
  readonly mono?: boolean
  readonly span?: DescriptionListSpan
  readonly className?: string
}

export interface DescriptionListProps extends Omit<ComponentProps<'div'>, 'children'> {
  readonly items: readonly DescriptionListItem[]
  readonly columns?: DescriptionListColumns
  readonly itemClassName?: string
}

function accessibleTitle(label: ReactNode, value: ReactNode, explicit: string | undefined): string | undefined {
  if (explicit !== undefined) return explicit
  const labelText = typeof label === 'string' || typeof label === 'number'
    ? String(label)
    : undefined
  const valueText = typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : undefined
  return labelText !== undefined && valueText !== undefined
    ? `${labelText} ${valueText}`
    : undefined
}

function columnsClassName(columns: DescriptionListColumns): string {
  if (columns === 3) return 'grid-cols-1 @2xl:grid-cols-3'
  if (columns === 2) return 'grid-cols-1 @md:grid-cols-2'
  return 'grid-cols-1'
}

function spanClassName(span: DescriptionListSpan | undefined, columns: DescriptionListColumns): string {
  if (span === undefined) return ''
  if (span === 'full') return 'col-span-full'
  if (columns === 1 || span === 1) return ''
  if (columns === 2) return span >= 2 ? '@md:col-span-2' : ''
  if (span === 2) return '@2xl:col-span-2'
  return '@2xl:col-span-3'
}

/**
 * 浅底字段块描述列表。
 *
 * 每个字段块只承载一组 label / value，适合配置详情、报告摘要和对象检查器。
 * 组件不理解字段含义；阈值、状态和交互都由调用方通过 ReactNode 组合。
 */
export function DescriptionList(props: DescriptionListProps) {
  const {
    items,
    columns = 2,
    itemClassName,
    className,
    ...rest
  } = props

  return (
    <div
      className={mergeClassNames('@container min-w-0', className)}
      data-slot="description-list"
      {...rest}
    >
      <dl
        className={mergeClassNames(
          'grid min-w-0 gap-1.5',
          columnsClassName(columns),
        )}
      >
        {items.map((item) => {
          const title = accessibleTitle(item.label, item.value, item.title)
          return (
            <div
              key={item.key}
              data-slot="description-list-item"
              className={mergeClassNames(
                'min-w-0 rounded-(--radius-ui-sm) border border-(--cf-line-overlay) bg-(--cf-surface-recessed) px-2.5 py-2',
                spanClassName(item.span, columns),
                itemClassName,
                item.className,
              )}
            >
              <dt
                className="min-w-0 break-words text-ui-2xs text-muted-foreground [overflow-wrap:anywhere]"
                title={title}
              >
                {item.label}
              </dt>
              <dd
                className={mergeClassNames(
                  'mt-1 min-w-0 break-words text-ui-xs font-medium text-foreground [overflow-wrap:anywhere]',
                  item.mono === true && 'font-mono tabular-nums',
                )}
                title={title}
              >
                {item.value}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
