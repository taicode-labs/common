import type { ReactNode } from 'react'
import { PlusIcon } from 'lucide-react'

import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import { mergeClassNames } from '../utils/merge-class-names/index.js'

export interface PageStateAction {
  readonly label: string
  readonly onClick: () => void
  readonly icon?: ReactNode
  /** 页面工具栏已有主操作时，用 `outline` 避免出现两个同权重按钮 */
  readonly variant?: 'default' | 'outline'
}

interface PageStateBaseProps {
  readonly title: string
  readonly description?: string
  readonly className?: string
}

export type PageStateProps =
  | (PageStateBaseProps & {
      readonly status: 'loading'
      readonly fullscreen?: boolean
    })
  | (PageStateBaseProps & {
      readonly status: 'empty'
      readonly icon?: ReactNode
      readonly action?: PageStateAction
    })

/**
 * 页面级占位状态。
 *
 * 加载与空数据共用同一个表面和尺寸，避免各页面再维护两套 `min-h`、阴影与居中规则。
 */
export function PageState(props: PageStateProps) {
  const { title, description, status, className } = props
  const fullscreen = status === 'loading' && props.fullscreen === true

  return (
    <div
      data-slot="page-state"
      data-state={status}
      role={status === 'loading' ? 'status' : undefined}
      aria-live={status === 'loading' ? 'polite' : undefined}
      aria-busy={status === 'loading' ? true : undefined}
      className={mergeClassNames(
        'flex items-center justify-center',
        fullscreen
          ? 'min-h-screen'
          : 'min-h-60 rounded-lg bg-card py-10 shadow-(--shadow-card) md:min-h-72',
        status === 'empty' && 'flex-col',
        className,
      )}
    >
      {status === 'loading' ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <Spinner className="size-8 text-muted-foreground" aria-hidden="true" />
          <div className="text-sm text-muted-foreground md:text-base">{title}</div>
          {description !== undefined && (
            <p className="max-w-sm px-4 text-xs text-muted-foreground md:text-sm">{description}</p>
          )}
        </div>
      ) : (
        <>
          {props.icon !== undefined && (
            <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-(--cf-surface-elevated) md:mb-4 md:size-11">
              <div className="size-5 text-muted-foreground md:size-6">{props.icon}</div>
            </div>
          )}
          <h3 className="mt-2 text-ui-md font-semibold">{title}</h3>
          {description !== undefined && (
            <p className="mt-1 max-w-sm px-4 text-center text-ui-sm text-muted-foreground">{description}</p>
          )}
          {props.action !== undefined && (
            <div className="mt-4 md:mt-6">
              <Button onClick={props.action.onClick} size="sm" variant={props.action.variant ?? 'default'}>
                {props.action.icon ?? <PlusIcon className="size-4" />}
                {props.action.label}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
