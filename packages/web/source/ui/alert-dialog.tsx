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
      className={mergeClassNames('data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 bg-black/10 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-50', className)}
      {...props}
    />
  )
}

function AlertDialogContent(params: React.ComponentProps<typeof AlertDialogPrimitive.Content> & AlertDialogContentParams) {
  const {
  className,
  size = 'default',
  children,
  ...props
} = params
  const childArray = React.Children.toArray(children)
  const footer = childArray.filter(child => React.isValidElement(child) && child.type === AlertDialogFooter)
  const content = childArray.filter(child => !(React.isValidElement(child) && child.type === AlertDialogFooter))

  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        data-size={size}
        className={mergeClassNames(
          // 与 DialogContent 共用同一套外框：灰色 6px 边框 + 白色内面板，
          // 确认框不再另起一种居中白卡样式。
          'data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] w-full max-w-none flex-col p-0 text-ui-md duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none outline-none sm:top-16 sm:bottom-auto sm:left-1/2 sm:max-h-[calc(100dvh-5rem)] sm:w-[calc(100%-2rem)] sm:max-w-md sm:-translate-x-1/2 group/alert-dialog-content',
          className
        )}
        {...props}
      >
        <div className="flex max-h-[inherit] w-full flex-col overflow-hidden rounded-t-xl bg-(--cf-surface-elevated) p-1.5 shadow-(--shadow-dialog) ring-1 ring-(--cf-line-overlay) sm:rounded-xl">
          <div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto rounded-lg bg-card px-4 py-4 ring-1 ring-(--cf-surface-fill)">
            {content}
          </div>
          {footer.length > 0 ? (
            <div className="shrink-0 bg-(--cf-surface-elevated) px-4 pt-3 pb-3">{footer}</div>
          ) : null}
        </div>
      </AlertDialogPrimitive.Content>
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
      className={mergeClassNames('text-ui-lg font-semibold leading-6 tracking-[-0.01em] sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2', className)}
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
