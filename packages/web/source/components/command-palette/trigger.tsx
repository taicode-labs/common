"use client"

import type { ComponentProps, ReactNode } from 'react'
import { SearchIcon } from 'lucide-react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { useCommandPalette } from './provider.js'

export interface CommandPaletteTriggerProps
  extends Omit<ComponentProps<'button'>, 'children' | 'onClick' | 'type'> {
  readonly label?: ReactNode
  readonly shortcut?: ReactNode
  readonly icon?: ReactNode
}

/**
 * 命令面板的标准侧栏触发入口。
 *
 * 触发按钮只负责打开 provider 注册的命令面板；快捷键监听由 provider 统一处理。
 */
export function CommandPaletteTrigger(props: CommandPaletteTriggerProps) {
  const {
    label = '快速搜索...',
    shortcut = '⌘K',
    icon = <SearchIcon className="size-4 shrink-0" aria-hidden="true" />,
    className,
    ...rest
  } = props
  const { isOpen, open } = useCommandPalette()

  return (
    <button
      {...rest}
      data-slot="command-palette-trigger"
      type="button"
      onClick={open}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      className={mergeClassNames(
        'flex h-(--control-sm) w-full items-center gap-2 rounded-(--radius-ui-md) bg-card px-2.5 text-left text-ui-sm text-muted-foreground shadow-[0_0_0_1px_var(--cf-line-overlay),0_1px_2px_rgb(0_0_0/0.05)] outline-none transition-colors duration-(--motion-fast) hover:bg-(--cf-surface-recessed) focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut === null || shortcut === undefined ? null : (
        <kbd className="shrink-0 rounded-(--radius-ui-xs) border border-border bg-muted px-1.5 py-0.5 text-ui-2xs text-muted-foreground">
          {shortcut}
        </kbd>
      )}
    </button>
  )
}
