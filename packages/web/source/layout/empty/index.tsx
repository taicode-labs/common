import type React from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { Button } from '../../components/button.js'
import { LoaderCircleIcon, PlusIcon } from 'lucide-react'

interface EmptyProps {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: {
    label: string
    onClick: () => void
    icon?: React.ReactNode
  }
}

interface LoadingStateProps {
  title: string
  description?: string
  fullscreen?: boolean
}

export function LoadingState(props: LoadingStateProps) {
  const { title, description, fullscreen = false } = props

  return (
    <div
      className={mergeClassNames(
        fullscreen
          ? 'flex min-h-screen items-center justify-center'
          : 'flex min-h-75 items-center justify-center rounded-lg border border-dashed py-8 md:min-h-100 md:py-12',
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <LoaderCircleIcon className="size-8 animate-spin text-muted-foreground" />
        <div className="text-sm text-muted-foreground md:text-base">{title}</div>
        {description && <p className="max-w-sm px-4 text-xs text-muted-foreground md:text-sm">{description}</p>}
      </div>
    </div>
  )
}

export function Empty(props: EmptyProps) {
  const { icon, title, description, action } = props

  return (
    <div className="flex min-h-75 flex-col items-center justify-center rounded-lg border border-dashed py-8 md:min-h-100 md:py-12">
      {icon && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted md:mb-4 md:size-12">
          <div className="size-5 text-muted-foreground md:size-6">{icon}</div>
        </div>
      )}
      <h3 className="mt-2 text-sm font-semibold md:text-base">{title}</h3>
      {description && <p className="mt-1 max-w-sm px-4 text-center text-xs text-muted-foreground md:text-sm">{description}</p>}
      {action && (
        <div className="mt-4 md:mt-6">
          <Button onClick={action.onClick} size="sm">
            {action.icon || <PlusIcon className="size-4" />}
            {action.label}
          </Button>
        </div>
      )}
    </div>
  )
}
