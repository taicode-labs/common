import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

type CardParams = {
  size?: 'default' | 'sm'
  /**
   * 表面层级
   *
   * - `default`：卡片，发丝描边 + 卡片底色，不再带阴影
   * - `muted`：淡灰面，用于读数、摘要等不需要独立边界的内容
   * - `plain`：透明底，只做分组的语义容器
   */
  variant?: 'default' | 'muted' | 'plain'
}

const cardVariantClasses = {
  default: 'bg-card shadow-(--shadow-card)',
  muted: 'bg-muted/60',
  plain: 'bg-transparent',
} as const

function Card(params: React.ComponentProps<'div'> & CardParams) {
  const { className, size = 'default', variant = 'default', ...props } = params
  return (
    <div
      data-slot="card"
      data-size={size}
      data-variant={variant}
      className={mergeClassNames(
        'text-card-foreground group/card flex flex-col overflow-hidden rounded-(--radius-ui-md) text-ui-sm *:[img:first-child]:rounded-t-(--radius-ui-md) *:[img:last-child]:rounded-b-(--radius-ui-md)',
        cardVariantClasses[variant],
        className,
      )}
      {...props}
    />
  )
}

function CardHeader(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-header"
      className={mergeClassNames(
        'group/card-header @container/card-header flex flex-col gap-1 bg-(--cf-surface-elevated) px-4 py-4 group-data-[size=sm]/card:px-3 group-data-[size=sm]/card:py-3',
        className,
      )}
      {...props}
    />
  )
}

function CardTitle(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-title"
      className={mergeClassNames('text-ui-md font-medium text-muted-foreground group-data-[size=sm]/card:text-ui-sm', className)}
      {...props}
    />
  )
}

function CardDescription(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="card-description" className={mergeClassNames('text-muted-foreground text-ui-sm', className)} {...props} />
}

function CardAction(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-action"
      className={mergeClassNames('ml-auto self-start', className)}
      {...props}
    />
  )
}

function CardContent(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="card-content" className={mergeClassNames('px-4 py-4 group-data-[size=sm]/card:px-3 group-data-[size=sm]/card:py-3', className)} {...props} />
}

function CardFooter(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-footer"
      className={mergeClassNames('flex items-center px-4 py-3 group-data-[size=sm]/card:px-3', className)}
      {...props}
    />
  )
}

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardAction, CardContent }
