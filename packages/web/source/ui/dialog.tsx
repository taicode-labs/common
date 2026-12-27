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
      className={mergeClassNames('data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 bg-(--cf-scrim) duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none fixed inset-0 isolate z-50', className)}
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
  const childArray = React.Children.toArray(children)
  const footer = childArray.filter(child => React.isValidElement(child) && child.type === DialogFooter)
  const content = childArray.filter(child => !(React.isValidElement(child) && child.type === DialogFooter))

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={mergeClassNames(
          'text-card-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] w-full max-w-none flex-col p-0 text-ui-md duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none outline-none sm:top-16 sm:bottom-auto sm:left-1/2 sm:max-h-[calc(100dvh-5rem)] sm:w-full sm:max-w-md sm:-translate-x-1/2',
          className
        )}
        {...props}
      >
        <div className="flex max-h-[inherit] w-full flex-col overflow-hidden rounded-t-xl bg-(--cf-surface-elevated) p-1.5 shadow-(--shadow-dialog) ring-1 ring-(--cf-line-overlay) sm:rounded-xl">
          {/*
           * 内容面板的 1px ring 需要压在 footer 之上，否则 footer 的浅灰底色会盖掉下沿，
           * 弹窗主体看起来就像没有下边框。抬一层 z-index 让 ring 完整露出。
           */}
          <div className="relative z-10 flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-lg bg-card ring-1 ring-(--cf-surface-fill)">
            {content}
          </div>
          {footer}
          {showCloseButton && (
            <DialogPrimitive.Close data-slot="dialog-close" asChild>
              <Button variant="ghost" className="absolute top-3.5 right-3.5 z-10" size="icon-sm">
                <XIcon />
                <span className="sr-only">Close</span>
              </Button>
            </DialogPrimitive.Close>
          )}
        </div>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="dialog-header"
      className={mergeClassNames('flex shrink-0 flex-col gap-1.5 px-4 py-4 pr-12', className)}
      {...props}
    />
  )
}

function DialogBody(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="dialog-body"
      className={mergeClassNames('min-h-0 flex-1 scroll-pb-2 overflow-y-auto px-4 py-4', className)}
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
        'flex shrink-0 flex-col-reverse gap-2 bg-(--cf-surface-elevated) px-4 pt-3 pb-3 sm:flex-row sm:justify-end sm:px-4',
        // 移动端底部弹层：按钮铺满整行，主操作在 DOM 末尾但在视觉上方
        '[&>*]:w-full sm:[&>*]:w-auto',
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
      className={mergeClassNames('text-ui-lg font-semibold leading-6 tracking-[-0.01em]', className)}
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
      className={mergeClassNames('text-muted-foreground *:[a]:hover:text-foreground text-ui-md *:[a]:underline *:[a]:underline-offset-3', className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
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
