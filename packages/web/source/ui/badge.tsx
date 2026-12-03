import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

type BadgeParams = { asChild?: boolean }

const badgeVariants = cva(
  "h-5 gap-1 rounded-full border-0 px-2 py-0.5 text-ui-xs font-medium transition-colors duration-(--motion-fast) has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:size-3! inline-flex items-center justify-center w-fit whitespace-nowrap shrink-0 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive overflow-hidden group/badge",
  {
    variants: {
      variant: {
        default: 'bg-(--cf-surface-fill) text-foreground [a]:hover:bg-(--cf-surface-recessed)',
        primary: 'bg-(--cf-primary-fill) text-primary-foreground shadow-[0_0_0_1px_var(--cf-primary-ring)] [a]:hover:opacity-90',
        secondary: 'bg-transparent text-muted-foreground [a]:hover:bg-muted',
        destructive: 'bg-destructive/10 [a]:hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 text-destructive dark:bg-destructive/20',
        info: 'bg-[var(--info-soft)] text-[var(--info)] focus-visible:ring-[var(--info)]/20',
        success: 'bg-[var(--success-soft)] text-[var(--success)] focus-visible:ring-[var(--success)]/20',
        warning: 'bg-[var(--warning-soft)] text-[var(--warning)] focus-visible:ring-[var(--warning)]/20',
        danger: 'bg-[var(--danger-soft)] text-[var(--danger)] focus-visible:ring-[var(--danger)]/20',
        outline: 'bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--cf-line-overlay)] [a]:hover:bg-muted [a]:hover:text-muted-foreground',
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
