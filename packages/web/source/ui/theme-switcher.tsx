import { Moon, Sun } from 'lucide-react'

import { useTheme } from '../core/theme.js'
import { Button } from './button.js'
import { useCommonT } from '../components/internal/use-common-t.js'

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
  const t = useCommonT()
  const {
    toLightLabel = t('common_web.theme.to_light', '切换到浅色模式'),
    toDarkLabel = t('common_web.theme.to_dark', '切换到深色模式'),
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
      {resolvedTheme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  )
}
