import { ChevronRightIcon } from 'lucide-react'
import { forwardRef, useEffect, useId, useRef, useState } from 'react'
import type { ComponentProps, MouseEvent as ReactMouseEvent, ReactNode } from 'react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { SurfaceCardHeaderContent } from './header-content.js'
import { SurfaceCardBody, SurfaceCardHeader, SurfaceCardShell } from './primitives.js'

const messages = {
  'zh-CN': {
    expand: '展开',
    collapse: '收起',
  },
  'en-US': {
    expand: 'Expand',
    collapse: 'Collapse',
  },
} as const

export interface CollapsibleSurfaceProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** 卡片标题，只写「这一块是什么」 */
  readonly title: ReactNode
  /** 口径说明，跟在标题后面，不单独占一行 */
  readonly description?: ReactNode
  readonly children: ReactNode
  readonly defaultOpen?: boolean
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  /** 标题条中的业务工具条，例如统计口径切换 */
  readonly toolbar?: ReactNode
  /** 标题条右侧操作，位于展开按钮之前 */
  readonly actions?: ReactNode
  readonly className?: string
  readonly headerClassName?: string
  readonly bodyClassName?: string
  readonly expandLabel?: string
  readonly collapseLabel?: string
}

/**
 * 可收起的 SurfaceCard。
 *
 * 标题条始终居中且尺寸不变，展开按钮独立放在最右侧，允许工具条与按钮并排而不会
 * 产生嵌套交互元素。内容区通过 CSS Grid 在 0fr / 1fr 间平滑过渡，收起时仍保留
 * DOM 并标记为 aria-hidden / inert，避免键盘焦点进入不可见内容。
 */
export const CollapsibleSurface = forwardRef<HTMLElement, CollapsibleSurfaceProps>(
  function CollapsibleSurface(props, ref) {
    const {
      title,
      description,
      children,
      defaultOpen = false,
      open: controlledOpen,
      onOpenChange,
      toolbar,
      actions,
      className,
      headerClassName,
      bodyClassName,
      expandLabel,
      collapseLabel,
      ...rest
    } = props
    const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
    const open = controlledOpen ?? uncontrolledOpen
    const baseId = useId()
    const titleId = `${baseId}-title`
    const contentId = `${baseId}-content`
    const contentRef = useRef<HTMLDivElement>(null)
    const t = useTranslate(messages)
    const label = open
      ? collapseLabel ?? t('collapse')
      : expandLabel ?? t('expand')
    const accessibleLabel = typeof title === 'string' || typeof title === 'number'
      ? `${label} ${String(title)}`
      : label

    useEffect(() => {
      const content = contentRef.current as (HTMLDivElement & { inert?: boolean }) | null
      if (content !== null) content.inert = !open
    }, [open])

    function updateOpen(next: boolean) {
      if (controlledOpen === undefined) setUncontrolledOpen(next)
      onOpenChange?.(next)
    }

    function handleHeaderClick(event: ReactMouseEvent<HTMLElement>) {
      const target = event.target
      if (
        !(target instanceof Element)
        || target.closest('button, a, input, select, textarea, [role="button"], [role="checkbox"], [role="switch"]') !== null
      ) {
        return
      }
      updateOpen(!open)
    }

    return (
      <SurfaceCardShell
        ref={ref}
        className={className}
        data-slot="collapsible-surface"
        data-state={open ? 'open' : 'closed'}
        {...rest}
      >
        <SurfaceCardHeader
          contentInset={open}
          className={mergeClassNames(
            'cursor-pointer transition-[padding] duration-(--motion-base) ease-(--ease-standard) motion-reduce:transition-none',
            headerClassName,
          )}
          onClick={handleHeaderClick}
        >
          <SurfaceCardHeaderContent
            title={title}
            titleId={titleId}
            description={description}
            toolbar={toolbar}
            actions={actions}
            trailing={(
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-muted-foreground"
                aria-expanded={open}
                aria-controls={contentId}
                aria-label={accessibleLabel}
                title={accessibleLabel}
                onClick={() => updateOpen(!open)}
              >
                <ChevronRightIcon
                  className={mergeClassNames(
                    'size-4 transition-transform duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none',
                    open && 'rotate-90',
                  )}
                  aria-hidden="true"
                />
              </Button>
            )}
          />
        </SurfaceCardHeader>
        {/* SurfaceCardBody 向上叠入标题条 8px 形成圆角接缝；外层需同步上移并预留空间，
            同时承担唯一的裁切职责，内层只做位移动画，否则圆角会被裁掉。 */}
        <div
          ref={contentRef}
          id={contentId}
          role="region"
          aria-labelledby={titleId}
          aria-hidden={!open}
          data-slot="collapsible-surface-content"
          data-state={open ? 'open' : 'closed'}
          className={mergeClassNames(
            'grid min-h-0 -mt-2 overflow-hidden pt-2 transition-[grid-template-rows,opacity] duration-(--motion-slow) ease-(--ease-out) will-change-[grid-template-rows,opacity] motion-reduce:transition-none',
            open
              ? 'grid-rows-[1fr] opacity-100'
              : 'pointer-events-none grid-rows-[0fr] opacity-0',
          )}
        >
          <div
            data-slot="collapsible-surface-content-inner"
            className={mergeClassNames(
              'min-h-0 transition-transform duration-(--motion-slow) ease-(--ease-out) will-change-transform motion-reduce:transition-none',
              open ? 'translate-y-0' : '-translate-y-1.5',
            )}
          >
            <SurfaceCardBody contentInset className={bodyClassName}>
              {children}
            </SurfaceCardBody>
          </div>
        </div>
      </SurfaceCardShell>
    )
  },
)
