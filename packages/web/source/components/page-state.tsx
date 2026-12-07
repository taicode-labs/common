import type { ReactNode } from 'react'
import { LoaderCircleIcon, PlusIcon } from 'lucide-react'

import { Button } from '../ui/button.js'

export interface EmptyProps {
  icon?: ReactNode
  title: string
  description?: string
  action?: {
    label: string
    onClick: () => void
    icon?: ReactNode
    /** 页面工具栏已有主操作时，用 `outline` 避免出现两个同权重按钮 */
    variant?: 'default' | 'outline'
  }
}

export interface LoadingStateProps {
  title: string
  description?: string
  fullscreen?: boolean
}

export function LoadingState(props: LoadingStateProps) {
  const { title, description, fullscreen = false } = props

  return (
    <div
      className={fullscreen
        ? 'flex min-h-screen items-center justify-center'
        : 'flex min-h-60 items-center justify-center rounded-lg bg-card py-10 shadow-(--shadow-card) md:min-h-72'}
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
    <div
      data-slot="empty"
      className="flex min-h-60 flex-col items-center justify-center rounded-lg bg-card py-10 shadow-(--shadow-card) md:min-h-72"
    >
      {icon && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-(--cf-surface-elevated) md:mb-4 md:size-11">
          <div className="size-5 text-muted-foreground md:size-6">{icon}</div>
        </div>
      )}
      <h3 className="mt-2 text-ui-md font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm px-4 text-center text-ui-sm text-muted-foreground">{description}</p>}
      {action && (
        <div className="mt-4 md:mt-6">
          <Button onClick={action.onClick} size="sm" variant={action.variant ?? 'default'}>
            {action.icon || <PlusIcon className="size-4" />}
            {action.label}
          </Button>
        </div>
      )}
    </div>
  )
}
