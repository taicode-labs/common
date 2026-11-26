import * as React from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'
import { Button } from './button.js'
import { XIcon } from 'lucide-react'

type DialogContentParams = {
  showCloseButton?: boolean
}

type DialogFooterParams = {
  showCloseButton?: boolean
}

function Dialog(params: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const {
  ...props
} = params
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger(params: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  const {
  ...props
} = params
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal(params: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  const {
  ...props
} = params
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose(params: React.ComponentProps<typeof DialogPrimitive.Close>) {
  const {
  ...props
} = params
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay(params: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  const {
  className,
  ...props
} = params
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={mergeClassNames('data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs fixed inset-0 isolate z-50', className)}
      {...props}
    />
  )
}

function DialogContent(params: React.ComponentProps<typeof DialogPrimitive.Content> & DialogContentParams) {
  const {
  className,
  children,
  showCloseButton = true,
  ...props
} = params
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={mergeClassNames(
          'bg-background data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 ring-foreground/10 grid max-w-[calc(100%-2rem)] gap-6 rounded-xl p-6 text-sm ring-1 duration-100 sm:max-w-md fixed top-1/2 left-1/2 z-50 w-full -translate-x-1/2 -translate-y-1/2 outline-none',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button variant="ghost" className="absolute top-4 right-4" size="icon-sm">
              <XIcon
              />
              <span className="sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="dialog-header"
      className={mergeClassNames('gap-2 flex flex-col', className)}
      {...props}
    />
  )
}

function DialogFooter(params: React.ComponentProps<'div'> & DialogFooterParams) {
  const {
  className,
  showCloseButton = false,
  children,
  ...props
} = params
  return (
    <div
      data-slot="dialog-footer"
      className={mergeClassNames(
        'gap-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end',
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle(params: React.ComponentProps<typeof DialogPrimitive.Title>) {
  const {
  className,
  ...props
} = params
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={mergeClassNames('leading-none font-medium', className)}
      {...props}
    />
  )
}

function DialogDescription(params: React.ComponentProps<typeof DialogPrimitive.Description>) {
  const {
  className,
  ...props
} = params
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={mergeClassNames('text-muted-foreground *:[a]:hover:text-foreground text-sm *:[a]:underline *:[a]:underline-offset-3', className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
