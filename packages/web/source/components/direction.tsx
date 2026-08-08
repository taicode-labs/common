"use client"

import * as React from "react"
import { Direction } from "radix-ui"

type DirectionProviderParams = {
  direction?: React.ComponentProps<typeof Direction.DirectionProvider>["dir"]
}

function DirectionProvider(params: React.ComponentProps<typeof Direction.DirectionProvider> & DirectionProviderParams) {
  const {
  dir,
  direction,
  children,
} = params
  return (
    <Direction.DirectionProvider dir={direction ?? dir}>
      {children}
    </Direction.DirectionProvider>
  )
}

const useDirection = Direction.useDirection

export { DirectionProvider, useDirection }
