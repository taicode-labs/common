import { CheckIcon, LanguagesIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu.js'

const messages = {
  'zh-CN': { switch_language: '切换语言' },
  'en-US': { switch_language: 'Switch language' },
}

/**
 * 一个可选语言。
 *
 * `mark` 是语言标记位（「中」、国旗、`EN` 等）。五个 console 应用的触发器
 * 形态各不相同，所以标记本身不做渲染约束，需要特殊形态时用 `renderTrigger`。
 */
export interface LanguageSwitcherOption {
  code: string
  label: string
  shortLabel: string
  mark?: string
}

export interface LanguageSwitcherProps {
  /** 可选语言；顺序即菜单顺序 */
  locales: readonly LanguageSwitcherOption[]
  /** 当前语言 code */
  value: string
  /** 选中某项时触发；路由、i18n 实例的更新由调用方实现 */
  onChange: (code: string) => void
  /**
   * 自定义触发器；入参是当前语言（`value` 不在 `locales` 里时为 `undefined`）。
   *
   * 必须返回单个可接收 ref 的元素，它会作为 `DropdownMenuTrigger` 的 asChild 子节点。
   */
  renderTrigger?: (current: LanguageSwitcherOption | undefined) => ReactNode
  /** 触发器的无障碍名称；不传时使用组件自带文案 */
  ariaLabel?: string
  /** 附加到默认触发器的 class */
  className?: string
}

/**
 * 语言切换下拉。
 *
 * 只负责下拉 UI 与选中态，**不碰路由**：组件不读 location、不调 router，
 * 也不持有 i18n 实例，换语言的实际动作完全由 `onChange` 决定。
 */
export function LanguageSwitcher(props: LanguageSwitcherProps) {
  const { locales, value, onChange, renderTrigger, ariaLabel, className } = props
  const t = useTranslate(messages)

  const current = locales.find(locale => locale.code === value)
  const label = ariaLabel ?? t('switch_language')

  const defaultTrigger = (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      className={className}
    >
      {current?.mark === undefined
        ? <LanguagesIcon className="size-4" aria-hidden="true" />
        : <span className="text-ui-xs font-semibold tracking-[-0.01em]" aria-hidden="true">{current.mark}</span>}
      <span className="sr-only">{current?.shortLabel ?? label}</span>
    </Button>
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {renderTrigger === undefined ? defaultTrigger : renderTrigger(current)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {locales.map(locale => (
          <DropdownMenuItem
            key={locale.code}
            onClick={() => onChange(locale.code)}
            className="flex items-center gap-2"
          >
            {locale.mark !== undefined && (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-(--radius-ui-xs) bg-(--cf-surface-fill) text-ui-2xs font-medium text-muted-foreground">
                {locale.mark}
              </span>
            )}
            <span>{locale.label}</span>
            {locale.code === value && (
              <CheckIcon className="ml-auto size-3.5 text-foreground" aria-hidden="true" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
