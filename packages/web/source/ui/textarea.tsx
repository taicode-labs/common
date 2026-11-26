import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Textarea(params: React.ComponentProps<'textarea'>) {
  const { className, ...props } = params
  return (
    <textarea
      data-slot="textarea"
      className={mergeClassNames(
        'border-input/60 bg-muted/50 hover:bg-muted/70 focus-visible:border-ring focus-visible:bg-background focus-visible:ring-ring/30 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border px-2.5 py-2 text-[13px] transition-[color,box-shadow,background-color] outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] aria-invalid:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-[13px]',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
