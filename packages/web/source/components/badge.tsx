import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

type BadgeParams = { asChild?: boolean }

const badgeVariants = cva(
  "h-5 gap-1 rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium transition-all has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:size-3! inline-flex items-center justify-center w-fit whitespace-nowrap shrink-0 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive overflow-hidden group/badge",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground [a]:hover:bg-primary/80',
        secondary: 'bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80',
        destructive: 'bg-destructive/10 [a]:hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 text-destructive dark:bg-destructive/20',
        success: 'border-green-600 bg-green-50 text-green-600 [a]:hover:bg-green-100 focus-visible:ring-green-600/20 dark:border-green-400 dark:bg-green-950 dark:text-green-400 dark:[a]:hover:bg-green-900',
        warning: 'border-orange-600 bg-orange-50 text-orange-600 [a]:hover:bg-orange-100 focus-visible:ring-orange-600/20 dark:border-orange-400 dark:bg-orange-950 dark:text-orange-400 dark:[a]:hover:bg-orange-900',
        outline: 'border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground',
        ghost: 'hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50',
        link: 'text-primary underline-offset-4 hover:underline',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function Badge(params: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & BadgeParams) {
  const { className, variant = 'default', asChild = false, ...props } = params
  const Comp = asChild ? Slot.Root : 'span'

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={mergeClassNames(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
