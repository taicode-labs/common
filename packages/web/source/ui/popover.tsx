import * as React from "react"
import { Popover as PopoverPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"

function Popover(params: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  const {
  ...props
} = params
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger(params: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  const {
  ...props
} = params
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent(params: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  const {
  className,
  align = "center",
  sideOffset = 4,
  ...props
} = params
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={mergeClassNames(
          "bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 flex flex-col gap-3 rounded-(--radius-ui-md) border-0 p-4 text-ui-sm shadow-(--shadow-popover) ring-1 ring-(--cf-line-overlay) duration-(--motion-fast) ease-(--ease-standard) z-50 w-72 origin-(--radix-popover-content-transform-origin) outline-hidden motion-reduce:animate-none",
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor(params: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  const {
  ...props
} = params
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

function PopoverHeader(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="popover-header"
      className={mergeClassNames("flex flex-col gap-1 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle(params: React.ComponentProps<"h2">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="popover-title"
      className={mergeClassNames("font-medium", className)}
      {...props}
    />
  )
}

function PopoverDescription(params: React.ComponentProps<"p">) {
  const {
  className,
  ...props
} = params
  return (
    <p
      data-slot="popover-description"
      className={mergeClassNames("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
}
