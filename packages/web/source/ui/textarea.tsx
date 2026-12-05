import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Textarea(params: React.ComponentProps<'textarea'>) {
  const { className, ...props } = params
  return (
    <textarea
      data-slot="textarea"
      className={mergeClassNames(
        'bg-card shadow-[0_0_0_1px_var(--cf-line-overlay)] hover:shadow-[0_0_0_1px_var(--cf-line-overlay-strong)] focus-visible:shadow-[0_0_0_1px_var(--cf-primary-ring)] focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:shadow-[0_0_0_1px_var(--destructive)] flex field-sizing-content min-h-20 w-full rounded-(--radius-ui-md) border-0 px-3 py-2 text-ui-md transition-[color,box-shadow,background-color] duration-(--motion-fast) outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
