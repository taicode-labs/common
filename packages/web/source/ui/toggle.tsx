import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Toggle as TogglePrimitive } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

const toggleVariants = cva(
  "hover:text-foreground aria-pressed:bg-muted focus-visible:border-primary focus-visible:ring-ring/30 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive gap-1 rounded-(--radius-ui-md) text-ui-sm font-medium transition-[color,box-shadow,background-color,border-color] duration-(--motion-fast) [&_svg:not([class*='size-'])]:size-4 group/toggle hover:bg-muted inline-flex items-center justify-center whitespace-nowrap outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        outline: 'border-input hover:bg-muted border bg-card',
      },
      size: {
        default: 'h-(--control-md) min-w-(--control-md) px-2',
        sm: 'h-(--control-sm) min-w-(--control-sm) px-1.5',
        lg: 'h-(--control-lg) min-w-(--control-lg) px-2.5',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Toggle(
  params: React.ComponentProps<typeof TogglePrimitive.Root> & VariantProps<typeof toggleVariants>,
) {
  const { className, variant = 'default', size = 'default', ...props } = params
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={mergeClassNames(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
