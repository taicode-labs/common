import { forwardRef, type HTMLAttributes } from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

export interface SeparatorProps extends HTMLAttributes<HTMLDivElement> {
  orientation?: 'horizontal' | 'vertical'
}

export const Separator = forwardRef<HTMLDivElement, SeparatorProps>(function Separator(
  { className, orientation = 'horizontal', ...props },
  ref,
) {
  return <div ref={ref} role="separator" aria-orientation={orientation} className={mergeClassNames('shrink-0 bg-border', orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px', className)} {...props} />
})

Separator.displayName = 'Separator'
