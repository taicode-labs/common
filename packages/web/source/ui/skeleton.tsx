import { mergeClassNames } from '../utils/merge-class-names/index.js'

function Skeleton(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return <div data-slot="skeleton" className={mergeClassNames('bg-muted rounded-md animate-pulse', className)} {...props} />
}

export { Skeleton }
