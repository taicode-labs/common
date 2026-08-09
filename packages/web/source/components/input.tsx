import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Input(params: React.ComponentProps<'input'>) {
  const { className, type, ...props } = params
  return (
    <input
      type={type}
      data-slot="input"
      className={mergeClassNames(
        'dark:bg-input/30 border-input focus-visible:border-ring aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 h-9 rounded-md border bg-transparent px-2.5 py-1 text-base transition-colors file:h-7 file:text-sm file:font-medium md:text-sm file:text-foreground placeholder:text-muted-foreground w-full min-w-0 outline-none file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
