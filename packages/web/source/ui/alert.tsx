import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

const alertVariants = cva('grid gap-0.5 rounded-lg border px-4 py-3 text-left text-sm has-data-[slot=alert-action]:relative has-data-[slot=alert-action]:pr-18 has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2.5 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*="size-"])]:size-4 w-full relative group/alert', {
  variants: {
    variant: {
      default: 'bg-card text-card-foreground',
      /**
       * 灰底提示
       *
       * 卡片内部已经有一层描边，提示再画边框就成了「卡片套卡片」。
       * 需要弱化的提示用淡灰底表达层级，不靠边框。
       */
      muted: 'border-transparent bg-muted/50 text-card-foreground',
      destructive: 'text-destructive bg-card *:data-[slot=alert-description]:text-destructive/90 *:[svg]:text-current',
    },
  },
  defaultVariants: { variant: 'default' },
})

function Alert(params: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  const { className, variant, ...props } = params
  return <div data-slot="alert" role="alert" className={mergeClassNames(alertVariants({ variant }), className)} {...props} />
}

function AlertTitle(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="alert-title" className={mergeClassNames('font-medium group-has-[>svg]/alert:col-start-2 [&_a]:hover:text-foreground [&_a]:underline [&_a]:underline-offset-3', className)} {...props} />
}

function AlertDescription(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="alert-description" className={mergeClassNames('text-muted-foreground text-sm text-balance md:text-pretty [&_p:not(:last-child)]:mb-4 [&_a]:hover:text-foreground [&_a]:underline [&_a]:underline-offset-3', className)} {...props} />
}

function AlertAction(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="alert-action" className={mergeClassNames('absolute top-2.5 right-3', className)} {...props} />
}

export { Alert, AlertTitle, AlertDescription, AlertAction }
