import * as React from 'react'
import { Slot } from 'radix-ui'
import { ChevronRightIcon, MoreHorizontalIcon } from 'lucide-react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Breadcrumb(params: React.ComponentProps<'nav'>) {
  const { className, ...props } = params

  return (
    <nav
      aria-label="breadcrumb"
      data-slot="breadcrumb"
      className={mergeClassNames(className)}
      {...props}
    />
  )
}

function BreadcrumbList(params: React.ComponentProps<'ol'>) {
  const { className, ...props } = params

  return (
    <ol
      data-slot="breadcrumb-list"
      className={mergeClassNames('text-muted-foreground gap-1.5 text-sm sm:gap-2.5 flex flex-wrap items-center break-words', className)}
      {...props}
    />
  )
}

function BreadcrumbItem(params: React.ComponentProps<'li'>) {
  const { className, ...props } = params

  return (
    <li
      data-slot="breadcrumb-item"
      className={mergeClassNames('gap-1.5 inline-flex items-center', className)}
      {...props}
    />
  )
}

type BreadcrumbLinkParams = { asChild?: boolean }

function BreadcrumbLink(params: React.ComponentProps<'a'> & BreadcrumbLinkParams) {
  const { asChild = false, className, ...props } = params
  const Comp = asChild ? Slot.Root : 'a'

  return (
    <Comp
      data-slot="breadcrumb-link"
      className={mergeClassNames('hover:text-foreground transition-colors', className)}
      {...props}
    />
  )
}

function BreadcrumbPage(params: React.ComponentProps<'span'>) {
  const { className, ...props } = params

  return (
    <span
      data-slot="breadcrumb-page"
      role="link"
      aria-disabled="true"
      aria-current="page"
      className={mergeClassNames('text-foreground font-normal', className)}
      {...props}
    />
  )
}

function BreadcrumbSeparator(params: React.ComponentProps<'li'>) {
  const { children, className, ...props } = params

  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={mergeClassNames('[&>svg]:size-3.5', className)}
      {...props}
    >
      {children ?? <ChevronRightIcon />}
    </li>
  )
}

function BreadcrumbEllipsis(params: React.ComponentProps<'span'>) {
  const { className, ...props } = params

  return (
    <span
      data-slot="breadcrumb-ellipsis"
      role="presentation"
      aria-hidden="true"
      className={mergeClassNames('size-5 [&>svg]:size-4 flex items-center justify-center', className)}
      {...props}
    >
      <MoreHorizontalIcon />
      <span className="sr-only">More</span>
    </span>
  )
}

export {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
}
