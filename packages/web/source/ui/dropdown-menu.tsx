"use client"

import * as React from "react"
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { CheckIcon, ChevronRightIcon } from "lucide-react"

type DropdownMenuItemParams = {
  inset?: boolean
  variant?: "default" | "destructive"
}

type DropdownMenuLabelParams = {
  inset?: boolean
}

type DropdownMenuSubTriggerParams = {
  inset?: boolean
}

function DropdownMenu(params: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const {
  ...props
} = params
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}

function DropdownMenuPortal(params: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>) {
  const {
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />
  )
}

function DropdownMenuTrigger(params: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  const {
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      {...props}
    />
  )
}

function DropdownMenuContent(params: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  const {
  className,
  align = "start",
  sideOffset = 4,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        align={align}
        className={mergeClassNames("data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 bg-popover text-popover-foreground border-0 min-w-36 rounded-(--radius-ui-md) p-1.5 shadow-(--shadow-popover) ring-1 ring-(--cf-line-overlay) duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none z-50 max-h-(--radix-dropdown-menu-content-available-height) w-(--radix-dropdown-menu-trigger-width) origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto data-[state=closed]:overflow-hidden", className )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

function DropdownMenuGroup(params: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  const {
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
  )
}

function DropdownMenuItem(params: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & DropdownMenuItemParams) {
  const {
  className,
  inset,
  variant = "default",
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={mergeClassNames(
        "focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:text-destructive not-data-[variant=destructive]:focus:**:text-accent-foreground gap-2 rounded-(--radius-ui-sm) px-2 py-1.5 text-ui-md [&_svg:not([class*='size-'])]:size-4 group/dropdown-menu-item relative flex cursor-default items-center outline-hidden select-none transition-colors duration-(--motion-fast) ease-(--ease-standard) data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem(params: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  const {
  className,
  children,
  checked,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={mergeClassNames(
        "focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground gap-2 rounded-(--radius-ui-sm) py-1.5 pr-8 pl-2 text-ui-md [&_svg:not([class*='size-'])]:size-4 relative flex cursor-default items-center outline-hidden select-none transition-colors duration-(--motion-fast) ease-(--ease-standard) data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      checked={checked}
      {...props}
    >
      <span
        className="pointer-events-none absolute right-2 flex items-center justify-center pointer-events-none"
        data-slot="dropdown-menu-checkbox-item-indicator"
      >
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon
          />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup(params: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  const {
  ...props
} = params
  return (
    <DropdownMenuPrimitive.RadioGroup
      data-slot="dropdown-menu-radio-group"
      {...props}
    />
  )
}

function DropdownMenuRadioItem(params: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  const {
  className,
  children,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={mergeClassNames(
        "focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground gap-2 rounded-(--radius-ui-sm) py-1.5 pr-8 pl-2 text-ui-md [&_svg:not([class*='size-'])]:size-4 relative flex cursor-default items-center outline-hidden select-none transition-colors duration-(--motion-fast) ease-(--ease-standard) data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <span
        className="pointer-events-none absolute right-2 flex items-center justify-center pointer-events-none"
        data-slot="dropdown-menu-radio-item-indicator"
      >
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon
          />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  )
}

function DropdownMenuLabel(params: React.ComponentProps<typeof DropdownMenuPrimitive.Label> & DropdownMenuLabelParams) {
  const {
  className,
  inset,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={mergeClassNames("text-muted-foreground px-2 py-1.5 text-xs font-medium data-[inset]:pl-8", className)}
      {...props}
    />
  )
}

function DropdownMenuSeparator(params: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  const {
  className,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={mergeClassNames("bg-border -mx-1 my-1 h-px", className)}
      {...props}
    />
  )
}

function DropdownMenuShortcut(params: React.ComponentProps<"span">) {
  const {
  className,
  ...props
} = params
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={mergeClassNames("text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground ml-auto text-xs tracking-widest", className)}
      {...props}
    />
  )
}

function DropdownMenuSub(params: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  const {
  ...props
} = params
  return <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" {...props} />
}

function DropdownMenuSubTrigger(params: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & DropdownMenuSubTriggerParams) {
  const {
  className,
  inset,
  children,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={mergeClassNames(
        "focus:bg-accent focus:text-accent-foreground data-open:bg-accent data-open:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground gap-2 rounded-sm px-2 py-1.5 text-sm [&_svg:not([class*='size-'])]:size-4 flex cursor-default items-center outline-hidden select-none transition-colors duration-(--motion-fast) ease-(--ease-standard) data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </DropdownMenuPrimitive.SubTrigger>
  )
}

function DropdownMenuSubContent(params: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  const {
  className,
  ...props
} = params
  return (
    <DropdownMenuPrimitive.SubContent
      data-slot="dropdown-menu-sub-content"
      className={mergeClassNames("data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 bg-popover text-popover-foreground min-w-[96px] rounded-(--radius-ui-md) border border-border p-1 shadow-(--shadow-popover) duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none z-50 origin-(--radix-dropdown-menu-content-transform-origin) overflow-hidden", className )}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
