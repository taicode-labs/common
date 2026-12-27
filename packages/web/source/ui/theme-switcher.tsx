import { Moon, Sun } from 'lucide-react'

import { useTheme } from '../core/builtin/theme/index.js'
import { Button } from './button.js'
import { useTranslate } from '../core/builtin/i18n/use-translate.js'

const messages = {
  'zh-CN': { to_light: '切换到浅色模式', to_dark: '切换到深色模式' },
  'en-US': { to_light: 'Switch to light mode', to_dark: 'Switch to dark mode' },
}

export interface ThemeSwitcherProps {
  toLightLabel?: string
  toDarkLabel?: string
}

/**
 * 主题切换按钮：读写内核的主题状态（持久化与 `<html>` 同步由 Provider 负责）。
 *
 * 需要应用里有内核挂载的主题 Provider；`defineWeb` 的标准装配已经包含。
 */
export function ThemeSwitcher(props: ThemeSwitcherProps) {
  const t = useTranslate(messages)
  const {
    toLightLabel = t('to_light'),
    toDarkLabel = t('to_dark'),
  } = props
  const { resolvedTheme, toggle } = useTheme()

  const label = resolvedTheme === 'dark' ? toLightLabel : toDarkLabel

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      {resolvedTheme === 'dark'
        ? <Sun className="size-4 animate-in fade-in-0 zoom-in-75 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none" />
        : <Moon className="size-4 animate-in fade-in-0 zoom-in-75 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none" />}
    </Button>
  )
}
