import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

type CardParams = { size?: 'default' | 'sm' }

function Card(params: React.ComponentProps<'div'> & CardParams) {
  const { className, size = 'default', ...props } = params
  return (
    <div
      data-slot="card"
      data-size={size}
      className={mergeClassNames(
        'ring-foreground/10 bg-card text-card-foreground gap-6 overflow-hidden rounded-xl py-6 text-sm shadow-xs ring-1 has-[>img:first-child]:pt-0 data-[size=sm]:gap-4 data-[size=sm]:py-4 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl group/card flex flex-col',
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
        'gap-1 rounded-t-xl px-6 group-data-[size=sm]/card:px-4 [.border-b]:pb-6 group-data-[size=sm]/card:[.border-b]:pb-4 group/card-header @container/card-header grid auto-rows-min items-start has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]',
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
      className={mergeClassNames('text-base leading-normal font-medium group-data-[size=sm]/card:text-sm', className)}
      {...props}
    />
  )
}

function CardDescription(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="card-description" className={mergeClassNames('text-muted-foreground text-sm', className)} {...props} />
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
  return <div data-slot="card-content" className={mergeClassNames('px-6 group-data-[size=sm]/card:px-4', className)} {...props} />
}

function CardFooter(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="card-footer"
      className={mergeClassNames('px-6 pb-6 group-data-[size=sm]/card:pb-4 flex items-center [.border-t]:pt-6 group-data-[size=sm]/card:[.border-t]:pt-4', className)}
      {...props}
    />
  )
}

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardAction, CardContent }
