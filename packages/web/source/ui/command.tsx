import * as React from "react"
import { Command as CommandPrimitive } from "cmdk"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./dialog.js"
import { SearchIcon, CheckIcon } from "lucide-react"

type CommandDialogParams = {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
}

function Command(params: React.ComponentProps<typeof CommandPrimitive>) {
  const {
  className,
  ...props
} = params
  return (
    <CommandPrimitive
      data-slot="command"
      className={mergeClassNames(
        "bg-popover text-popover-foreground rounded-lg! p-1 flex size-full flex-col overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

function CommandDialog(params: React.ComponentProps<typeof Dialog> & CommandDialogParams) {
  const {
  title = "Command Palette",
  description = "Search for a command to run...",
  children,
  className,
  showCloseButton = false,
  ...props
} = params
  return (
    <Dialog {...props}>
      <DialogHeader className="sr-only">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <DialogContent
        className={mergeClassNames(
          "top-1/3 translate-y-0 overflow-visible p-0",
          className
        )}
        showCloseButton={showCloseButton}
      >
        {children}
      </DialogContent>
    </Dialog>
  )
}

function CommandInput(params: React.ComponentProps<typeof CommandPrimitive.Input>) {
  const {
  className,
  ...props
} = params
  return (
    <div data-slot="command-input-wrapper" className="flex h-[47px] shrink-0 items-center gap-2 border-b border-border px-4">
      <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={mergeClassNames(
          "h-full min-w-0 flex-1 border-0 bg-transparent text-ui-md outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    </div>
  )
}

function CommandList(params: React.ComponentProps<typeof CommandPrimitive.List>) {
  const {
  className,
  ...props
} = params
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={mergeClassNames(
        "no-scrollbar max-h-72 scroll-py-1 outline-none overflow-x-hidden overflow-y-auto",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty(params: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  const {
  className,
  ...props
} = params
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={mergeClassNames("py-6 text-center text-sm", className)}
      {...props}
    />
  )
}

function CommandGroup(params: React.ComponentProps<typeof CommandPrimitive.Group>) {
  const {
  className,
  ...props
} = params
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={mergeClassNames("text-foreground [&_[cmdk-group-heading]]:text-muted-foreground overflow-hidden p-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium", className)}
      {...props}
    />
  )
}

function CommandSeparator(params: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  const {
  className,
  ...props
} = params
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={mergeClassNames("bg-border -mx-1 h-px w-auto", className)}
      {...props}
    />
  )
}

function CommandItem(params: React.ComponentProps<typeof CommandPrimitive.Item>) {
  const {
  className,
  children,
  ...props
} = params
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={mergeClassNames(
        "data-selected:bg-muted data-selected:text-foreground data-selected:**:[svg]:text-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-ui-md outline-hidden select-none transition-colors duration-(--motion-fast) ease-(--ease-standard) [&_svg:not([class*='size-'])]:size-4 group/command-item data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <CheckIcon className="ml-auto opacity-0 transition-opacity duration-(--motion-fast) ease-(--ease-standard) group-has-[[data-slot=command-shortcut]]/command-item:hidden group-data-[checked=true]/command-item:opacity-100" />
    </CommandPrimitive.Item>
  )
}

function CommandShortcut(params: React.ComponentProps<"span">) {
  const {
  className,
  ...props
} = params
  return (
    <span
      data-slot="command-shortcut"
      className={mergeClassNames("text-muted-foreground group-data-selected/command-item:text-foreground ml-auto text-xs tracking-widest", className)}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
