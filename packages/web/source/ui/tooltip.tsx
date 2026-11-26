"use client"

import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"

function TooltipProvider(params: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  const {
  delayDuration = 0,
  ...props
} = params
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip(params: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const {
  ...props
} = params
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger(params: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const {
  ...props
} = params
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent(params: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const {
  className,
  sideOffset = 0,
  children,
  ...props
} = params
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={mergeClassNames(
          "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 rounded-md px-3 py-1.5 text-xs bg-foreground text-background z-50 w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin)",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground z-50 translate-y-[calc(-50%_-_2px)]" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
