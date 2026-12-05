import * as React from 'react'
import { Drawer as DrawerPrimitive } from 'vaul'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Drawer(params: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  // vaul 默认把整个内容区当成拖拽手柄：用户选中抽屉里的文字时会被识别成滑动关闭。
  // 桌面端默认只允许显式 handle 拖动；需要滑动关闭的调用方显式传 handleOnly={false}。
  const { handleOnly = true, ...props } = params
  return <DrawerPrimitive.Root data-slot="drawer" handleOnly={handleOnly} {...props} />
}

function DrawerTrigger(params: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  const { ...props } = params
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal(params: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  const { ...props } = params
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />
}

function DrawerClose(params: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  const { ...props } = params
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay(params: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  const { className, ...props } = params
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      className={mergeClassNames('data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 bg-black/10 supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-50', className)}
      {...props}
    />
  )
}

function DrawerContent(params: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  const { className, children, ...props } = params
  return (
    <DrawerPortal data-slot="drawer-portal">
      <DrawerOverlay />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        className={mergeClassNames(
          'bg-background flex h-auto flex-col text-sm data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:max-h-[80vh] data-[vaul-drawer-direction=bottom]:rounded-t-xl data-[vaul-drawer-direction=bottom]:border-t data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:rounded-r-xl data-[vaul-drawer-direction=left]:border-r data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:rounded-l-xl data-[vaul-drawer-direction=right]:border-l data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80vh] data-[vaul-drawer-direction=top]:rounded-b-xl data-[vaul-drawer-direction=top]:border-b data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm group/drawer-content fixed z-50',
          className,
        )}
        {...props}
      >
        <div
          data-vaul-drawer-handle
          className="bg-muted mx-auto mt-4 hidden h-1.5 w-[100px] shrink-0 cursor-grab rounded-full group-data-[vaul-drawer-direction=bottom]/drawer-content:block group-data-[vaul-drawer-direction=top]/drawer-content:block"
        />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
}

function DrawerHeader(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="drawer-header"
      className={mergeClassNames('gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-1.5 md:text-left flex flex-col', className)}
      {...props}
    />
  )
}

function DrawerFooter(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div data-slot="drawer-footer" className={mergeClassNames('gap-2 p-4 mt-auto flex flex-col', className)} {...props} />
  )
}

function DrawerTitle(params: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  const { className, ...props } = params
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={mergeClassNames('text-foreground font-medium', className)}
      {...props}
    />
  )
}

function DrawerDescription(params: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  const { className, ...props } = params
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={mergeClassNames('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export { Drawer, DrawerPortal, DrawerOverlay, DrawerTrigger, DrawerClose, DrawerContent, DrawerHeader, DrawerFooter, DrawerTitle, DrawerDescription }
