"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { ChevronDownIcon, CheckIcon, ChevronUpIcon } from "lucide-react"

type SelectTriggerParams = {
  size?: "sm" | "default"
}

function Select(params: React.ComponentProps<typeof SelectPrimitive.Root>) {
  const {
  ...props
} = params
  return <SelectPrimitive.Root data-slot="select" {...props} />
}

function SelectGroup(params: React.ComponentProps<typeof SelectPrimitive.Group>) {
  const {
  className,
  ...props
} = params
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={mergeClassNames("scroll-my-1 p-1", className)}
      {...props}
    />
  )
}

function SelectValue(params: React.ComponentProps<typeof SelectPrimitive.Value>) {
  const {
  ...props
} = params
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger(params: React.ComponentProps<typeof SelectPrimitive.Trigger> & SelectTriggerParams) {
  const {
  className,
  size = "default",
  children,
  ...props
} = params
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={mergeClassNames(
        "group/select-trigger bg-card shadow-[0_0_0_1px_var(--cf-line-overlay)] hover:shadow-[0_0_0_1px_var(--cf-line-overlay-strong)] focus-visible:shadow-[0_0_0_1px_var(--cf-primary-ring)] data-[placeholder]:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:shadow-[0_0_0_1px_var(--destructive)] gap-1.5 rounded-(--radius-ui-md) border-0 py-2 pr-2 pl-3 text-ui-md transition-[color,box-shadow,background-color] duration-(--motion-fast) data-[size=default]:h-(--control-md) data-[size=sm]:h-(--control-sm) *:data-[slot=select-value]:flex *:data-[slot=select-value]:gap-1.5 [&_svg:not([class*='size-'])]:size-4 flex w-full items-center justify-between whitespace-nowrap outline-none disabled:cursor-not-allowed disabled:opacity-50 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="text-muted-foreground size-4 pointer-events-none transition-transform duration-(--motion-fast) ease-(--ease-standard) group-data-[state=open]/select-trigger:rotate-180" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent(params: React.ComponentProps<typeof SelectPrimitive.Content>) {
  const {
  className,
  children,
  position = "item-aligned",
  align = "center",
  ...props
} = params
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        data-align-trigger={position === "item-aligned"}
        className={mergeClassNames("bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 min-w-36 max-w-[calc(100vw-1rem)] rounded-(--radius-ui-md) border-0 p-1.5 shadow-(--shadow-popover) ring-1 ring-(--cf-line-overlay) duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none relative z-50 max-h-(--radix-select-content-available-height) origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto data-[align-trigger=true]:animate-none", position ==="popper"&&"data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1", className )}
        position={position}
        align={align}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          data-position={position}
          className={mergeClassNames(
            "w-full min-w-0 data-[position=popper]:h-[var(--radix-select-trigger-height)] data-[position=popper]:min-w-[var(--radix-select-trigger-width)]",
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel(params: React.ComponentProps<typeof SelectPrimitive.Label>) {
  const {
  className,
  ...props
} = params
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={mergeClassNames("text-muted-foreground px-2 py-1.5 text-xs", className)}
      {...props}
    />
  )
}

function SelectItem(params: React.ComponentProps<typeof SelectPrimitive.Item>) {
  const {
  className,
  children,
  ...props
} = params
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={mergeClassNames(
        "focus:bg-muted focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground gap-2 rounded-(--radius-ui-sm) py-1.5 pr-8 pl-2 text-ui-md [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2 relative flex w-full cursor-default items-center outline-hidden select-none transition-colors duration-(--motion-fast) ease-(--ease-standard) data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="pointer-events-none" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator(params: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  const {
  className,
  ...props
} = params
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={mergeClassNames("bg-border -mx-1 my-1 h-px pointer-events-none", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton(params: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  const {
  className,
  ...props
} = params
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={mergeClassNames("bg-popover z-10 flex cursor-default items-center justify-center py-1 [&_svg:not([class*='size-'])]:size-4", className)}
      {...props}
    >
      <ChevronUpIcon
      />
    </SelectPrimitive.ScrollUpButton>
  )
}

function SelectScrollDownButton(params: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  const {
  className,
  ...props
} = params
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={mergeClassNames("bg-popover z-10 flex cursor-default items-center justify-center py-1 [&_svg:not([class*='size-'])]:size-4", className)}
      {...props}
    >
      <ChevronDownIcon
      />
    </SelectPrimitive.ScrollDownButton>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
