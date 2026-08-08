import * as React from 'react'
import { Label as LabelPrimitive } from 'radix-ui'

import { cn } from '../../utils/cn/index.js'

function Label(params: React.ComponentProps<typeof LabelPrimitive.Root>) {
  const { className, ...props } = params
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        'gap-2 text-sm leading-none font-medium group-data-[disabled=true]:opacity-50 peer-disabled:opacity-50 flex items-center select-none group-data-[disabled=true]:pointer-events-none peer-disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    />
  )
}

export { Label }
