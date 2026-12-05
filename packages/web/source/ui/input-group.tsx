import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { Button } from "./button.js"
import { Input } from "./input.js"
import { Textarea } from "./textarea.js"

function InputGroup(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="input-group"
      role="group"
      className={mergeClassNames(
        "border-input bg-card dark:bg-input/30 has-[[data-slot=input-group-control]:focus-visible]:border-primary has-[[data-slot=input-group-control]:focus-visible]:ring-ring/30 has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[[data-slot][aria-invalid=true]]:border-destructive dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40 h-(--control-md) rounded-(--radius-ui-md) border transition-[color,box-shadow] duration-(--motion-fast) has-[[data-slot=input-group-control]:focus-visible]:ring-2 has-[[data-slot][aria-invalid=true]]:ring-2 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5 [[data-slot=combobox-content]_&]:focus-within:border-inherit [[data-slot=combobox-content]_&]:focus-within:ring-0 group/input-group relative flex w-full min-w-0 items-center outline-none has-[>textarea]:h-auto",
        className
      )}
      {...props}
    />
  )
}

const inputGroupAddonVariants = cva(
  "text-muted-foreground h-auto gap-2 py-1.5 text-ui-sm font-medium group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-(--radius-ui-xs) [&>svg:not([class*='size-'])]:size-4 flex cursor-text items-center justify-center select-none",
  {
    variants: {
      align: {
        "inline-start": "pl-2 has-[>button]:ml-[-0.25rem] has-[>kbd]:ml-[-0.15rem] order-first",
        "inline-end": "pr-2 has-[>button]:mr-[-0.25rem] has-[>kbd]:mr-[-0.15rem] order-last",
        "block-start":
          "px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2 order-first w-full justify-start",
        "block-end":
          "px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2 order-last w-full justify-start",
      },
    },
    defaultVariants: {
      align: "inline-start",
    },
  }
)

function InputGroupAddon(params: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
  const {
  className,
  align = "inline-start",
  ...props
} = params
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={mergeClassNames(inputGroupAddonVariants({ align }), className)}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) {
          return
        }
        e.currentTarget.parentElement?.querySelector("input")?.focus()
      }}
      {...props}
    />
  )
}

const inputGroupButtonVariants = cva(
  "gap-2 text-ui-sm shadow-none flex items-center",
  {
    variants: {
      size: {
        xs: "h-(--control-xs) gap-1 rounded-(--radius-ui-xs) px-1.5 [&>svg:not([class*='size-'])]:size-3.5",
        sm: "",
        "icon-xs": "size-(--control-xs) rounded-(--radius-ui-xs) p-0 has-[>svg]:p-0",
        "icon-sm": "size-(--control-sm) p-0 has-[>svg]:p-0",
      },
    },
    defaultVariants: {
      size: "xs",
    },
  }
)

function InputGroupButton(params: Omit<React.ComponentProps<typeof Button>, "size"> &
  VariantProps<typeof inputGroupButtonVariants>) {
    const {
  className,
  type = "button",
  variant = "ghost",
  size = "xs",
  ...props
} = params
  return (
    <Button
      type={type}
      data-size={size}
      variant={variant}
      className={mergeClassNames(inputGroupButtonVariants({ size }), className)}
      {...props}
    />
  )
}

function InputGroupText(params: React.ComponentProps<"span">) {
  const { className, ...props } = params
  return (
    <span
      className={mergeClassNames(
        "text-muted-foreground gap-2 text-ui-sm [&_svg:not([class*='size-'])]:size-4 flex items-center [&_svg]:pointer-events-none",
        className
      )}
      {...props}
    />
  )
}

function InputGroupInput(params: React.ComponentProps<"input">) {
  const {
  className,
  ...props
} = params
  return (
    <Input
      data-slot="input-group-control"
      className={mergeClassNames("rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent flex-1", className)}
      {...props}
    />
  )
}

function InputGroupTextarea(params: React.ComponentProps<"textarea">) {
  const {
  className,
  ...props
} = params
  return (
    <Textarea
      data-slot="input-group-control"
      className={mergeClassNames("rounded-none border-0 bg-transparent py-2 shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent flex-1 resize-none", className)}
      {...props}
    />
  )
}

export {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupInput,
  InputGroupTextarea,
}
