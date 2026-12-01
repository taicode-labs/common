import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { Separator } from "./separator.js"

type ItemParams = { asChild?: boolean }

function ItemGroup(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      role="list"
      data-slot="item-group"
      className={mergeClassNames(
        "gap-4 has-[[data-size=sm]]:gap-2.5 has-[[data-size=xs]]:gap-2 group/item-group flex w-full flex-col",
        className
      )}
      {...props}
    />
  )
}

function ItemSeparator(params: React.ComponentProps<typeof Separator>) {
  const {
  className,
  ...props
} = params
  return (
    <Separator
      data-slot="item-separator"
      orientation="horizontal"
      className={mergeClassNames("my-2", className)}
      {...props}
    />
  )
}

const itemVariants = cva(
  "[a]:hover:bg-muted rounded-(--radius-ui-md) border text-ui-md w-full group/item focus-visible:border-ring focus-visible:ring-ring/50 flex items-center flex-wrap outline-none transition-colors duration-(--motion-fast) focus-visible:ring-2 [a]:transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent",
        outline: "border-border",
        muted: "bg-muted/50 border-transparent",
      },
      size: {
        default: "gap-3.5 px-4 py-3.5",
        sm: "gap-2.5 px-3 py-2.5",
        xs: "gap-2 px-2.5 py-2 [[data-slot=dropdown-menu-content]_&]:p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Item(params: React.ComponentProps<"div"> &
  VariantProps<typeof itemVariants> & ItemParams) {
    const {
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
} = params
  const Comp = asChild ? Slot.Root : "div"
  return (
    <Comp
      data-slot="item"
      data-variant={variant}
      data-size={size}
      className={mergeClassNames(itemVariants({ variant, size, className }))}
      {...props}
    />
  )
}

const itemMediaVariants = cva(
  "gap-2 group-has-[[data-slot=item-description]]/item:translate-y-0.5 group-has-[[data-slot=item-description]]/item:self-start flex shrink-0 items-center justify-center [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        icon: "[&_svg:not([class*='size-'])]:size-4",
        image: "size-10 overflow-hidden rounded-sm group-data-[size=sm]/item:size-8 group-data-[size=xs]/item:size-6 [&_img]:size-full [&_img]:object-cover",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function ItemMedia(params: React.ComponentProps<"div"> & VariantProps<typeof itemMediaVariants>) {
  const {
  className,
  variant = "default",
  ...props
} = params
  return (
    <div
      data-slot="item-media"
      data-variant={variant}
      className={mergeClassNames(itemMediaVariants({ variant, className }))}
      {...props}
    />
  )
}

function ItemContent(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="item-content"
      className={mergeClassNames(
        "gap-1 group-data-[size=xs]/item:gap-0 flex flex-1 flex-col [&+[data-slot=item-content]]:flex-none",
        className
      )}
      {...props}
    />
  )
}

function ItemTitle(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="item-title"
      className={mergeClassNames(
        "gap-2 text-sm leading-snug font-medium underline-offset-4 line-clamp-1 flex w-fit items-center",
        className
      )}
      {...props}
    />
  )
}

function ItemDescription(params: React.ComponentProps<"p">) {
  const { className, ...props } = params
  return (
    <p
      data-slot="item-description"
      className={mergeClassNames(
        "text-muted-foreground text-left text-sm leading-normal group-data-[size=xs]/item:text-xs [&>a:hover]:text-primary line-clamp-2 font-normal [&>a]:underline [&>a]:underline-offset-4",
        className
      )}
      {...props}
    />
  )
}

function ItemActions(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="item-actions"
      className={mergeClassNames("gap-2 flex items-center", className)}
      {...props}
    />
  )
}

function ItemHeader(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="item-header"
      className={mergeClassNames(
        "gap-2 flex basis-full items-center justify-between",
        className
      )}
      {...props}
    />
  )
}

function ItemFooter(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="item-footer"
      className={mergeClassNames(
        "gap-2 flex basis-full items-center justify-between",
        className
      )}
      {...props}
    />
  )
}

export {
  Item,
  ItemMedia,
  ItemContent,
  ItemActions,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  ItemDescription,
  ItemHeader,
  ItemFooter,
}
