import type { HTMLAttributes, ReactNode } from 'react'

import { cn } from '../../utils/cn/index.js'

export interface PageShellProps extends HTMLAttributes<HTMLElement> {
  maxWidth?: '2xl' | '4xl' | '6xl' | '7xl' | 'full'
}

const maxWidthClasses: Record<NonNullable<PageShellProps['maxWidth']>, string> = {
  '2xl': 'max-w-2xl',
  '4xl': 'max-w-4xl',
  '6xl': 'max-w-6xl',
  '7xl': 'max-w-7xl',
  full: 'max-w-none',
}

export function PageShell({ className, maxWidth = '7xl', ...props }: PageShellProps) {
  return <main className={cn('mx-auto w-full px-4 py-6 sm:px-6 md:py-10 lg:px-8', maxWidthClasses[maxWidth], className)} {...props} />
}

export interface PageHeaderProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode
  description?: ReactNode
  toolbar?: ReactNode
}

export function PageHeader({ title, description, toolbar, className, ...props }: PageHeaderProps) {
  if (!title && !description && !toolbar) return null

  return (
    <header className={cn('mb-6 border-b border-border/70 pb-4', className)} {...props}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {title && <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>}
          {description && <p className="mt-1 line-clamp-2 text-sm leading-5 text-muted-foreground">{description}</p>}
        </div>
        {toolbar && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">{toolbar}</div>}
      </div>
    </header>
  )
}
