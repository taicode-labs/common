import type { ComponentProps, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export type DescriptionListColumns = 1 | 2 | 3
export type DescriptionListSpan = 1 | 2 | 3 | 'full'
export type DescriptionListVariant = 'pockets' | 'board' | 'label-strips' | 'value-first'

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
  readonly variant?: DescriptionListVariant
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

function listClassName(variant: DescriptionListVariant, columns: DescriptionListColumns): string {
  if (variant === 'board') {
    return mergeClassNames(
      'grid min-w-0 gap-px overflow-hidden rounded-(--radius-ui-md) border border-(--cf-line) bg-(--cf-line)',
      columnsClassName(columns),
    )
  }
  return mergeClassNames('grid min-w-0 gap-1.5', columnsClassName(columns))
}

function itemVariantClassName(variant: DescriptionListVariant): string {
  switch (variant) {
    case 'board':
      return 'bg-card px-3 py-2.5'
    case 'label-strips':
      return 'grid grid-cols-[104px_minmax(0,1fr)] items-baseline gap-3 rounded-(--radius-ui-sm) bg-(--cf-surface-recessed) px-2.5 py-2'
    case 'value-first':
      return 'flex flex-col rounded-(--radius-ui-sm) bg-(--cf-surface-recessed) px-2.5 py-2'
    default:
      return 'rounded-(--radius-ui-sm) border border-(--cf-line-overlay) bg-(--cf-surface-recessed) px-2.5 py-2'
  }
}

function definitionClassName(variant: DescriptionListVariant, mono: boolean): string {
  const monoClassName = mono ? 'font-mono tabular-nums' : ''
  if (variant === 'value-first') {
    return mergeClassNames(
      'order-first m-0 min-w-0 break-words text-ui-sm font-semibold text-foreground [overflow-wrap:anywhere]',
      monoClassName,
    )
  }
  if (variant === 'label-strips') {
    return mergeClassNames(
      'm-0 min-w-0 break-words text-ui-xs font-medium text-foreground [overflow-wrap:anywhere]',
      monoClassName,
    )
  }
  return mergeClassNames(
    'mt-1 min-w-0 break-words text-ui-xs font-medium text-foreground [overflow-wrap:anywhere]',
    monoClassName,
  )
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
 * 场景化字段描述列表。
 *
 * 每个字段只承载一组 label / value。`pockets` 是通用浅底块，`board` 用于紧凑
 * 配置摘要，`label-strips` 适合抽屉和报告，`value-first` 用于值优先的概览摘要。
 * 组件不理解字段含义；阈值、状态和交互都由调用方通过 ReactNode 组合。
 */
export function DescriptionList(props: DescriptionListProps) {
  const {
    items,
    variant = 'pockets',
    columns: columnsProp,
    itemClassName,
    className,
    ...rest
  } = props
  const columns = columnsProp ?? (variant === 'label-strips' ? 1 : 2)

  return (
    <div
      className={mergeClassNames('@container min-w-0', className)}
      data-slot="description-list"
      data-variant={variant}
      {...rest}
    >
      <dl className={listClassName(variant, columns)}>
        {items.map((item) => {
          const title = accessibleTitle(item.label, item.value, item.title)
          return (
            <div
              key={item.key}
              data-slot="description-list-item"
              className={mergeClassNames(
                'min-w-0',
                itemVariantClassName(variant),
                spanClassName(item.span, columns),
                itemClassName,
                item.className,
              )}
            >
              <dt
                className={mergeClassNames(
                  'min-w-0 break-words text-ui-2xs text-muted-foreground [overflow-wrap:anywhere]',
                  variant === 'value-first' && 'mt-1 font-medium',
                )}
                title={title}
              >
                {item.label}
              </dt>
              <dd
                className={definitionClassName(variant, item.mono === true)}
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
