"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { mergeClassNames } from "../utils/merge-class-names/index.js"

function Progress(params: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const {
  className,
  value,
  ...props
} = params
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={mergeClassNames(
        "bg-muted h-1.5 rounded-full relative flex w-full items-center overflow-x-hidden",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="bg-primary size-full flex-1 transition-all"
        style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
