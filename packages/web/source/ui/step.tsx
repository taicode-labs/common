import type { ComponentProps, ReactNode } from 'react'
import { CheckIcon } from 'lucide-react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

export interface StepItem {
  readonly key: string
  readonly label: ReactNode
  /** 可选的原生提示文本，用于补充步骤含义 */
  readonly title?: string
}

export interface StepProps extends Omit<ComponentProps<'nav'>, 'onSelect'> {
  readonly steps: readonly StepItem[]
  readonly current: number
  readonly completed?: readonly number[]
  /** 不传时仅作步骤展示；传入后非当前步骤可点击切换 */
  readonly onSelect?: (index: number) => void
}

/**
 * 通用步骤导航。
 *
 * 只表达步骤顺序、当前项、已完成项和可选的切换行为；表单校验、提交和弹窗结构
 * 都留在业务层。
 */
export function Step(props: StepProps) {
  const {
    steps,
    current,
    completed = [],
    onSelect,
    className,
    ...navProps
  } = props

  return (
    <nav
      data-slot="step"
      className={mergeClassNames(
        'shrink-0 border-b border-border bg-(--cf-surface-recessed)/35 px-4 py-3 sm:px-5',
        className,
      )}
      {...navProps}
    >
      <ol className="flex items-center">
        {steps.map((item, index) => {
          const active = index === current
          const validated = completed.includes(index)
          const complete = validated && !active
          const interactive = !active && onSelect !== undefined
          const content = (
            <>
              <span
                className={mergeClassNames(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-semibold transition-all',
                  active
                    ? 'border-(--cf-primary-fill) bg-(--cf-primary-fill) text-primary-foreground ring-4 ring-(--cf-primary-fill)/12'
                    : complete
                      ? 'border-(--cf-primary-fill)/25 bg-(--cf-primary-fill)/10 text-(--cf-primary-fill)'
                      : 'border-border bg-background text-muted-foreground group-hover:border-foreground/25 group-hover:text-foreground',
                )}
                aria-hidden="true"
              >
                {complete ? <CheckIcon className="size-3.5" strokeWidth={2.25} /> : index + 1}
              </span>
              <span
                className={mergeClassNames(
                  'truncate text-ui-sm transition-colors',
                  active
                    ? 'font-semibold text-foreground'
                    : complete
                      ? 'font-medium text-foreground/75 group-hover:text-foreground'
                      : 'font-medium text-muted-foreground group-hover:text-foreground',
                )}
              >
                {item.label}
              </span>
            </>
          )
          const itemClassName = mergeClassNames(
            'group flex min-w-0 items-center gap-2.5 rounded-(--radius-ui-md) py-1 text-left outline-none transition-colors',
            interactive
              ? 'cursor-pointer focus-visible:ring-2 focus-visible:ring-(--cf-primary-fill)/35 focus-visible:ring-offset-2 focus-visible:ring-offset-background'
              : 'cursor-default',
          )

          return (
            <li
              key={item.key}
              className={mergeClassNames(
                'flex min-w-0 items-center',
                index < steps.length - 1 ? 'flex-1' : 'shrink-0',
              )}
            >
              {interactive ? (
                <button
                  type="button"
                  title={item.title}
                  className={itemClassName}
                  onClick={() => { onSelect(index) }}
                >
                  {content}
                </button>
              ) : (
                <div
                  title={item.title}
                  className={itemClassName}
                  aria-current={active ? 'step' : undefined}
                >
                  {content}
                </div>
              )}
              {index < steps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={mergeClassNames(
                    'mx-3 h-px min-w-4 flex-1 transition-colors',
                    validated ? 'bg-(--cf-primary-fill)/35' : 'bg-border',
                  )}
                />
              ) : null}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
