import type { HTMLAttributes } from 'react'

import { cn } from '../../utils/cn/index.js'

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />
}
