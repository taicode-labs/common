import * as React from 'react'
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'
import { Button } from './button.js'

type AlertDialogContentParams = {
  size?: 'default' | 'sm'
}

function AlertDialog(params: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  const {
  ...props
} = params
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function AlertDialogTrigger(params: React.ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  const {
  ...props
} = params
  return (
    <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
  )
}

function AlertDialogPortal(params: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  const {
  ...props
} = params
  return (
    <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />
  )
}

function AlertDialogOverlay(params: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  const {
  className,
  ...props
} = params
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      className={mergeClassNames('data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-50', className)}
      {...props}
    />
  )
}

function AlertDialogContent(params: React.ComponentProps<typeof AlertDialogPrimitive.Content> & AlertDialogContentParams) {
  const {
  className,
  size = 'default',
  ...props
} = params
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        data-size={size}
        className={mergeClassNames(
          'data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 bg-background ring-foreground/10 gap-6 rounded-xl p-6 ring-1 duration-100 data-[size=default]:max-w-xs data-[size=sm]:max-w-xs data-[size=default]:sm:max-w-lg group/alert-dialog-content fixed top-1/2 left-1/2 z-50 grid w-full -translate-x-1/2 -translate-y-1/2 outline-none',
          className
        )}
        {...props}
      />
    </AlertDialogPortal>
  )
}

function AlertDialogHeader(params: React.ComponentProps<'div'>) {
  const {
  className,
  ...props
} = params
  return (
    <div
      data-slot="alert-dialog-header"
      className={mergeClassNames('grid grid-rows-[auto_1fr] place-items-center gap-1.5 text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-6 sm:group-data-[size=default]/alert-dialog-content:place-items-start sm:group-data-[size=default]/alert-dialog-content:text-left sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]', className)}
      {...props}
    />
  )
}

function AlertDialogFooter(params: React.ComponentProps<'div'>) {
  const {
  className,
  ...props
} = params
  return (
    <div
      data-slot="alert-dialog-footer"
      className={mergeClassNames(
        'flex flex-col-reverse gap-2 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:justify-end',
        className
      )}
      {...props}
    />
  )
}

function AlertDialogMedia(params: React.ComponentProps<'div'>) {
  const {
  className,
  ...props
} = params
  return (
    <div
      data-slot="alert-dialog-media"
      className={mergeClassNames("bg-muted mb-2 inline-flex size-16 items-center justify-center rounded-md sm:group-data-[size=default]/alert-dialog-content:row-span-2 *:[svg:not([class*='size-'])]:size-8", className)}
      {...props}
    />
  )
}

function AlertDialogTitle(params: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  const {
  className,
  ...props
} = params
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={mergeClassNames('text-lg font-medium sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2', className)}
      {...props}
    />
  )
}

function AlertDialogDescription(params: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  const {
  className,
  ...props
} = params
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={mergeClassNames('text-muted-foreground *:[a]:hover:text-foreground text-sm text-balance md:text-pretty *:[a]:underline *:[a]:underline-offset-3', className)}
      {...props}
    />
  )
}

function AlertDialogAction(params: React.ComponentProps<typeof AlertDialogPrimitive.Action> &
  Pick<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
    const {
  className,
  variant = 'default',
  size = 'default',
  ...props
} = params
  return (
    <Button variant={variant} size={size} asChild>
      <AlertDialogPrimitive.Action
        data-slot="alert-dialog-action"
        className={mergeClassNames(className)}
        {...props}
      />
    </Button>
  )
}

function AlertDialogCancel(params: React.ComponentProps<typeof AlertDialogPrimitive.Cancel> &
  Pick<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
    const {
  className,
  variant = 'outline',
  size = 'default',
  ...props
} = params
  return (
    <Button variant={variant} size={size} asChild>
      <AlertDialogPrimitive.Cancel
        data-slot="alert-dialog-cancel"
        className={mergeClassNames(className)}
        {...props}
      />
    </Button>
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
