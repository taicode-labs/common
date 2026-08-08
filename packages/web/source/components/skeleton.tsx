import type { HTMLAttributes } from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={mergeClassNames('animate-pulse rounded-md bg-muted', className)} {...props} />
}
