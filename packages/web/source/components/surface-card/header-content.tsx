import type { ReactNode } from 'react'

export interface SurfaceCardHeaderContentProps {
  readonly title?: ReactNode
  readonly description?: ReactNode
  readonly toolbar?: ReactNode
  readonly actions?: ReactNode
  readonly titleId?: string
  readonly trailing?: ReactNode
}

/** SurfaceCard 与 CollapsibleSurface 共用的标题条内容布局。 */
export function SurfaceCardHeaderContent(props: SurfaceCardHeaderContentProps) {
  const { title, description, toolbar, actions, titleId, trailing } = props

  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {title !== undefined && (
          <h2
            id={titleId}
            className="min-w-0 truncate text-ui-sm font-medium text-muted-foreground"
          >
            {title}
          </h2>
        )}
        {description !== undefined && (
          <p className="hidden min-w-0 truncate text-ui-2xs text-muted-foreground sm:block">
            {description}
          </p>
        )}
      </div>
      {toolbar !== undefined && (
        <div className="flex min-w-0 max-w-[60%] shrink-0 items-center">
          {toolbar}
        </div>
      )}
      {actions !== undefined && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
        </div>
      )}
      {trailing}
    </>
  )
}
