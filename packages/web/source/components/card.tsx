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
  default: 'border-border bg-card border',
  muted: 'border-transparent bg-muted/50 border',
  plain: 'border-transparent bg-transparent border',
} as const

function Card(params: React.ComponentProps<'div'> & CardParams) {
  const { className, size = 'default', variant = 'default', ...props } = params
  return (
    <div
      data-slot="card"
      data-size={size}
      data-variant={variant}
      className={mergeClassNames(
        'text-card-foreground group/card flex flex-col gap-5 overflow-hidden rounded-xl py-5 text-sm has-[>img:first-child]:pt-0 data-[size=sm]:gap-4 data-[size=sm]:py-4 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl',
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
        'gap-1 rounded-t-xl px-5 group-data-[size=sm]/card:px-4 [.border-b]:pb-5 group-data-[size=sm]/card:[.border-b]:pb-4 group/card-header @container/card-header grid auto-rows-min items-start has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]',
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
      className={mergeClassNames('text-sm leading-normal font-medium group-data-[size=sm]/card:text-[13px]', className)}
      {...props}
    />
  )
}

function CardDescription(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="card-description" className={mergeClassNames('text-muted-foreground text-[13px] leading-5', className)} {...props} />
}

function CardAction(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-action"
      className={mergeClassNames('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)}
      {...props}
    />
  )
}

function CardContent(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="card-content" className={mergeClassNames('px-5 group-data-[size=sm]/card:px-4', className)} {...props} />
}

function CardFooter(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-footer"
      className={mergeClassNames('px-5 pb-5 group-data-[size=sm]/card:pb-4 flex items-center [.border-t]:pt-5 group-data-[size=sm]/card:[.border-t]:pt-4', className)}
      {...props}
    />
  )
}

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardAction, CardContent }
