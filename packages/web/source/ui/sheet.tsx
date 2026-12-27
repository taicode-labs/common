import * as React from "react"
import { Dialog as SheetPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { Button } from "./button.js"
import { XIcon } from "lucide-react"

type SheetContentParams = {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
  /**
   * 右侧 / 左侧抽屉的宽度档位。
   *
   * 不传时保持基础抽屉宽度；需要承载表格或分栏详情时用统一 token，
   * 业务页面不要再写 `w-[...]` 直接覆写。
   */
  size?: "sm" | "md" | "lg" | "xl" | "2xl" | "wide"
}

const SHEET_WIDTH: Record<NonNullable<SheetContentParams["size"]>, string> = {
  sm: "sm:max-w-(--dialog-width-sm)",
  md: "sm:max-w-(--dialog-width-md)",
  lg: "sm:max-w-(--dialog-width-lg)",
  xl: "sm:max-w-(--dialog-width-xl)",
  "2xl": "sm:max-w-(--dialog-width-2xl)",
  wide: "sm:max-w-(--sheet-width-wide)",
}

function Sheet(params: React.ComponentProps<typeof SheetPrimitive.Root>) {
  const { ...props } = params
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger(params: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  const {
  ...props
} = params
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose(params: React.ComponentProps<typeof SheetPrimitive.Close>) {
  const {
  ...props
} = params
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal(params: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  const {
  ...props
} = params
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay(params: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  const {
  className,
  ...props
} = params
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={mergeClassNames("data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 bg-black/20 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none data-ending-style:opacity-0 data-starting-style:opacity-0 fixed inset-0 z-50", className)}
      {...props}
    />
  )
}

function SheetContent(params: React.ComponentProps<typeof SheetPrimitive.Content> & SheetContentParams) {
  const {
  className,
  children,
  side = "right",
  showCloseButton = true,
  size,
  ...props
} = params
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        className={mergeClassNames("bg-sidebar text-sidebar-foreground data-open:animate-in data-closed:animate-out data-[side=right]:data-closed:slide-out-to-right-10 data-[side=right]:data-open:slide-in-from-right-10 data-[side=left]:data-closed:slide-out-to-left-10 data-[side=left]:data-open:slide-in-from-left-10 data-[side=top]:data-closed:slide-out-to-top-10 data-[side=top]:data-open:slide-in-from-top-10 data-closed:fade-out-0 data-open:fade-in-0 data-[side=bottom]:data-closed:slide-out-to-bottom-10 data-[side=bottom]:data-open:slide-in-from-bottom-10 fixed z-50 flex flex-col gap-4 bg-clip-padding text-ui-sm shadow-(--shadow-overlay) transition duration-(--motion-base) ease-(--ease-standard) data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:border-r data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:border-l data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b", size === undefined ? "data-[side=left]:w-3/4 data-[side=right]:w-3/4 data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm" : "w-full", size === undefined ? undefined : SHEET_WIDTH[size], className)}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close data-slot="sheet-close" asChild>
            <Button variant="ghost" className="absolute top-4 right-4" size="icon-sm">
              <XIcon
              />
              <span className="sr-only">Close</span>
            </Button>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="sheet-header"
      className={mergeClassNames("gap-1.5 p-4 flex flex-col", className)}
      {...props}
    />
  )
}

function SheetFooter(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="sheet-footer"
      className={mergeClassNames("gap-2 p-4 mt-auto flex flex-col", className)}
      {...props}
    />
  )
}

function SheetTitle(params: React.ComponentProps<typeof SheetPrimitive.Title>) {
  const {
  className,
  ...props
} = params
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={mergeClassNames("text-foreground text-base font-semibold", className)}
      {...props}
    />
  )
}

function SheetDescription(params: React.ComponentProps<typeof SheetPrimitive.Description>) {
  const {
  className,
  ...props
} = params
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={mergeClassNames("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
