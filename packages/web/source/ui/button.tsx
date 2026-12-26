import * as React from 'react'
import { Slot } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

type ButtonParams = {
  asChild?: boolean
}

const buttonVariants = cva(
  "focus-visible:ring-ring/35 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:ring-2 rounded-(--radius-ui-md) border-0 text-ui-sm font-medium focus-visible:ring-2 [&_svg:not([class*='size-'])]:size-4 inline-flex items-center justify-center whitespace-nowrap transition-[background-color,color,box-shadow,opacity] duration-(--motion-fast) disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none shrink-0 [&_svg]:shrink-0 outline-none group/button select-none",
  {
    variants: {
      variant: {
        default: 'bg-(--cf-primary-fill) text-primary-foreground shadow-[0_0_0_1px_var(--cf-primary-ring),0_1px_2px_rgb(0_0_0/0.05)] hover:bg-(--cf-primary-fill-hover) active:brightness-95',
        outline: 'bg-card text-foreground shadow-[0_0_0_1px_var(--cf-line-overlay),0_1px_2px_rgb(0_0_0/0.05)] hover:bg-(--cf-surface-recessed) active:bg-secondary aria-expanded:bg-muted',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost: 'hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 focus-visible:border-destructive/40',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-(--control-md) gap-1.5 px-3 in-data-[slot=button-group]:rounded-(--radius-ui-sm) has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5',
        xs: 'h-(--control-xs) gap-1 rounded-(--radius-ui-sm) px-2 text-ui-xs in-data-[slot=button-group]:rounded-(--radius-ui-sm) has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*="size-"])]:size-3',
        sm: 'h-(--control-sm) gap-1 rounded-(--radius-ui-md) px-2.5 in-data-[slot=button-group]:rounded-(--radius-ui-sm) has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        lg: 'h-(--control-lg) gap-1.5 rounded-(--radius-ui-md) px-2.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3',
        icon: 'size-(--control-md)',
        'icon-xs': 'size-(--control-xs) rounded-(--radius-ui-sm) in-data-[slot=button-group]:rounded-(--radius-ui-sm) [&_svg:not([class*="size-"])]:size-3',
        'icon-sm': 'size-(--control-sm) rounded-(--radius-ui-md) in-data-[slot=button-group]:rounded-(--radius-ui-sm)',
        'icon-lg': 'size-(--control-lg)',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & ButtonParams
>(function Button(params, ref) {
  const { className, variant = 'default', size = 'default', asChild = false, ...props } = params
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      ref={ref}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={mergeClassNames(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
})

export { Button, buttonVariants }
