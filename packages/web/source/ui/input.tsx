import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(function InputComponent(params, ref) {
  const { className, type, ...props } = params
  return (
    <input
      ref={ref}
      type={type}
      data-slot="input"
      className={mergeClassNames(
        'bg-card shadow-[0_0_0_1px_var(--cf-line-overlay)] hover:shadow-[0_0_0_1px_var(--cf-line-overlay-strong)] focus-visible:shadow-[0_0_0_1px_var(--cf-primary-ring)] focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:shadow-[0_0_0_1px_var(--destructive)] h-(--control-md) min-w-0 w-full rounded-(--radius-ui-md) border-0 bg-clip-padding px-3 py-px text-ui-md transition-[color,box-shadow,background-color] duration-(--motion-fast) outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-ui-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
})

Input.displayName = 'Input'

export { Input }
