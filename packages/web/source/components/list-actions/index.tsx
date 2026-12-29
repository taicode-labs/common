import { Children, Fragment, isValidElement } from 'react'
import type { ComponentProps, PropsWithChildren, ReactElement, ReactNode } from 'react'
import { EllipsisIcon, RefreshCwIcon, XIcon, SearchIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useIsMobile } from '../../hooks/use-is-mobile/index.js'
import { Button, buttonVariants } from '../../ui/button.js'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui/dropdown-menu.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface ListActionProps {
  /** 操作图标，建议传 14px 的 lucide 图标 */
  icon: ReactNode
  label: string
  onClick: () => void
  /** 危险操作使用红色描边/文字 */
  tone?: 'default' | 'danger'
  disabled?: boolean
  className?: string
}

const messages = {
  'zh-CN': {
    more_actions: '更多操作',
  },
  'en-US': {
    more_actions: 'More actions',
  },
}

/**
 * 列表操作列的统一样式：图标 + 文字。
 *
 * 表格里不要再用「一会儿纯图标、一会儿纯文字」的两套操作：
 * 纯图标辨识成本高，纯文字又缺少视觉锚点，图标 + 文字是统一且高效的读法。
 */
export function ListAction(props: ListActionProps) {
  const { icon, label, onClick, tone = 'default', disabled, className } = props

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={mergeClassNames(
        // hover 必须可见：表格操作列靠它反馈可点，过淡等于没有反馈
        'h-7 gap-1.5 px-2 text-ui-xs font-medium transition-colors hover:bg-foreground/10 hover:text-foreground',
        tone === 'danger' && 'text-destructive hover:bg-destructive/15 hover:text-destructive',
        className,
      )}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      <span className="[&>svg]:size-3.5" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </Button>
  )
}

function collectListActions(children: ReactNode): Array<ReactElement<ListActionProps>> {
  const actions: Array<ReactElement<ListActionProps>> = []

  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    if (child.type === Fragment) {
      const fragmentProps = child.props as { children?: ReactNode }
      actions.push(...collectListActions(fragmentProps.children))
      return
    }
    if (child.type === ListAction) {
      actions.push(child as ReactElement<ListActionProps>)
    }
  })

  return actions
}

function MobileListAction(props: ListActionProps) {
  const { icon, label, onClick, tone = 'default', disabled } = props

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={mergeClassNames(
        'text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
        tone === 'danger' && 'text-destructive hover:bg-destructive/15 hover:text-destructive',
      )}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      <span className="[&>svg]:size-3.5" aria-hidden="true">{icon}</span>
    </Button>
  )
}

/**
 * 表格行操作。
 *
 * 桌面端保持“图标 + 文字”的单行按钮；移动端受列宽限制，单个操作收成图标按钮，
 * 两个及以上操作自动收进菜单。业务页面继续声明 `ListAction`，不需要自己判断断点。
 */
export function ListActions(props: PropsWithChildren) {
  const isMobile = useIsMobile()
  const t = useTranslate(messages)
  const actions = collectListActions(props.children)

  if (!isMobile) {
    // 操作列必须保持单行：换行会把 44px 的行撑高，也会让「启用/编辑/删除」看起来不齐
    return <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">{props.children}</div>
  }

  if (actions.length === 0) {
    return <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">{props.children}</div>
  }

  if (actions.length <= 1) {
    const onlyAction = actions[0]
    if (onlyAction === undefined) return null

    return (
      <div className="flex items-center justify-end whitespace-nowrap">
        <MobileListAction {...onlyAction.props} />
      </div>
    )
  }

  return (
    <div className="flex items-center justify-end whitespace-nowrap">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={mergeClassNames(
              buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
              'text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
            )}
            aria-label={t('more_actions')}
            title={t('more_actions')}
          >
            <EllipsisIcon className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {actions.map((action, index) => {
            const { icon, label, onClick, tone = 'default', disabled } = action.props
            return (
              <DropdownMenuItem
                key={action.key ?? `${label}-${index}`}
                variant={tone === 'danger' ? 'destructive' : 'default'}
                disabled={disabled}
                onSelect={onClick}
              >
                <span className="[&>svg]:size-3.5" aria-hidden="true">{icon}</span>
                <span>{label}</span>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export interface ResponsiveActionButtonProps extends Omit<ComponentProps<typeof Button>, 'children' | 'size'> {
  readonly icon: ReactNode
  readonly label: string
}

/**
 * 列表页的主操作按钮。
 *
 * 桌面端显示图标与文案；窄屏收成与 `sm` 按钮等宽的图标按钮，既不让工具条
 * 挤压筛选，也保留可访问名称。页面不要再重复手写这套断点类名。
 */
export function ResponsiveActionButton(props: ResponsiveActionButtonProps) {
  const { icon, label, className, type = 'button', ...rest } = props

  return (
    <Button
      {...rest}
      type={type}
      size="sm"
      className={mergeClassNames(
        'w-(--control-sm) gap-1.5 px-0 md:w-auto md:px-2.5',
        className,
      )}
      aria-label={rest['aria-label'] ?? label}
    >
      {icon}
      <span className="sr-only md:not-sr-only">{label}</span>
    </Button>
  )
}

export type RefreshButtonProps = {
  onClick: () => void
  loading?: boolean
  label?: string
}

export function RefreshButton(props: RefreshButtonProps) {
  const { onClick, loading = false, label = 'Refresh' } = props

  return (
    <Button variant="outline" size="icon-sm" onClick={onClick} disabled={loading} aria-label={label} title={label}>
      <RefreshCwIcon className={loading ? 'size-4 animate-spin' : 'size-4'} />
    </Button>
  )
}

export type ResetButtonProps = {
  onClick: () => void
  label?: string
}

export function ResetButton(props: ResetButtonProps) {
  const { onClick, label = 'Reset' } = props

  return (
    <Button onClick={onClick} variant="outline" size="icon-sm" aria-label={label} title={label}>
      <XIcon className="size-4" />
    </Button>
  )
}

export type FilterActionsProps = {
  onApply: () => void
  onReset: () => void
  onRefresh?: () => void
  loading?: boolean
  applyLabel?: string
  resetLabel?: string
  refreshLabel?: string
}

export function FilterActions(props: FilterActionsProps) {
  const { onApply, onReset, onRefresh, loading = false, applyLabel = '应用筛选', resetLabel = '重置', refreshLabel = '刷新' } = props

  return (
    <div className="flex shrink-0 items-center gap-2">
      <Button onClick={onApply} size="sm">
        <SearchIcon className="size-4" />
        {applyLabel}
      </Button>
      <ResetButton onClick={onReset} label={resetLabel} />
      {onRefresh && <RefreshButton onClick={onRefresh} loading={loading} label={refreshLabel} />}
    </div>
  )
}
