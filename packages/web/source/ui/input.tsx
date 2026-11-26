import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Input(params: React.ComponentProps<'input'>) {
  const { className, type, ...props } = params
  return (
    <input
      type={type}
      data-slot="input"
      className={mergeClassNames(
        'border-input/60 bg-muted/50 hover:bg-muted/70 focus-visible:border-ring focus-visible:bg-background focus-visible:ring-ring/30 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 dark:bg-input/30 h-9 min-w-0 w-full rounded-md border bg-clip-padding px-2.5 py-1 text-[13px] transition-[color,box-shadow,background-color] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:ring-[3px] aria-invalid:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-[13px]',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
