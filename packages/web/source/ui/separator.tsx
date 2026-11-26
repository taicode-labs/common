import * as React from 'react'
import { Separator as SeparatorPrimitive } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Separator(params: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  const { className, orientation = 'horizontal', decorative = true, ...props } = params
  return (
    <SeparatorPrimitive.Root
      data-slot="separator"
      decorative={decorative}
      orientation={orientation}
      className={mergeClassNames(
        'bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch',
        className,
      )}
      {...props}
    />
  )
}

export { Separator }
