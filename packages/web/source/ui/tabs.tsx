"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Tabs as TabsPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"

function Tabs(params: React.ComponentProps<typeof TabsPrimitive.Root>) {
  const {
  className,
  orientation = "horizontal",
  ...props
} = params
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={mergeClassNames(
        "gap-2 group/tabs flex data-[orientation=horizontal]:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "rounded-(--radius-ui-md) p-px group-data-horizontal/tabs:h-(--control-md) data-[variant=line]:rounded-none data-[variant=line]:p-0 group/tabs-list text-muted-foreground inline-flex w-fit items-center justify-center group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col",
  {
    variants: {
      variant: {
        default: "bg-(--cf-surface-recessed)",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList(params: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
    const {
  className,
  variant = "default",
  ...props
} = params
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={mergeClassNames(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger(params: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const {
  className,
  ...props
} = params
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={mergeClassNames(
        "gap-1.5 rounded-(--radius-ui-sm) border-0 px-2.5 text-ui-md font-medium [&_svg:not([class*='size-'])]:size-4 focus-visible:ring-ring/50 focus-visible:outline-ring text-muted-foreground hover:text-foreground relative inline-flex h-(--control-sm) flex-none items-center justify-center whitespace-nowrap transition-colors duration-(--motion-fast) ease-(--ease-standard) group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start focus-visible:ring-2 focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent group-data-[variant=line]/tabs-list:data-active:shadow-none group-data-[variant=line]/tabs-list:data-active:ring-0 dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "data-active:bg-card data-active:text-foreground data-active:shadow-[0_0_0_1px_var(--cf-line-overlay),0_1px_3px_rgb(0_0_0/0.1),0_1px_2px_-1px_rgb(0_0_0/0.1)] dark:data-active:bg-card",
        "after:bg-primary after:absolute after:opacity-0 after:transition-opacity after:duration-(--motion-fast) after:ease-(--ease-standard) group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function TabsContent(params: React.ComponentProps<typeof TabsPrimitive.Content>) {
  const {
  className,
  ...props
} = params
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={mergeClassNames("text-sm flex-1 outline-none data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
