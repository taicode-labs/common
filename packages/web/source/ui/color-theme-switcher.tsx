import { CheckIcon, PaletteIcon, RotateCcwIcon } from 'lucide-react'

import {
  DEFAULT_WEB_COLOR_THEME,
  WEB_COLOR_THEMES,
  useColorTheme,
  type WebColorTheme,
} from '../core/builtin/theme/color-theme.js'
import { Button } from './button.js'
import { Popover, PopoverContent, PopoverTrigger } from './popover.js'
import { useTranslate } from '../core/builtin/i18n/use-translate.js'

const THEME_LABELS: Readonly<Record<WebColorTheme, string>> = {
  neutral: 'Neutral',
  cloudflare: 'Blue',
}

const messages = {
  'zh-CN': {
    trigger: '切换主题色',
    title: '主题色',
    description: '选择操作色与品牌色。',
    reset: '恢复默认',
  },
  'en-US': {
    trigger: 'Change color theme',
    title: 'Color theme',
    description: 'Choose action and brand colors.',
    reset: 'Restore default',
  },
}

export interface ColorThemeSwitcherProps {
  readonly triggerLabel?: string
  readonly title?: string
  readonly description?: string
  readonly resetLabel?: string
}

/**
 * Reusable product-palette picker. It consumes the kernel-mounted color-theme
 * context and previews each palette with the same primary/brand split used by
 * the runtime tokens.
 */
export function ColorThemeSwitcher(props: ColorThemeSwitcherProps) {
  const t = useTranslate(messages)
  const {
    triggerLabel = t('trigger'),
    title = t('title'),
    description = t('description'),
    resetLabel = t('reset'),
  } = props
  const { colorTheme, resetColorTheme, setColorTheme } = useColorTheme()

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={triggerLabel}
          title={triggerLabel}
        >
          <PaletteIcon className="size-4" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="w-[min(15rem,calc(100vw-2rem))] gap-2.5 p-2.5"
      >
        <div className="px-1 pt-0.5">
          <p className="text-ui-sm font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-ui-xs leading-5 text-muted-foreground">{description}</p>
        </div>

        <div role="radiogroup" aria-label={title} className="grid gap-0.5">
          {WEB_COLOR_THEMES.map((option) => {
            const selected = option.id === colorTheme
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => { setColorTheme(option.id) }}
                className="flex min-h-9 items-center gap-2.5 rounded-(--radius-ui-sm) px-2 py-1.5 text-left outline-none transition-colors hover:bg-(--cf-surface-recessed) focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-(--cf-surface-recessed)"
              >
                <span
                  className="flex size-6 shrink-0 overflow-hidden rounded-(--radius-ui-xs) shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]"
                  aria-hidden="true"
                >
                  <span className="h-full w-2/3" style={{ backgroundColor: option.primary }} />
                  <span className="h-full w-1/3" style={{ backgroundColor: option.brand }} />
                </span>
                <span className="min-w-0 flex-1 truncate text-ui-sm font-medium text-foreground">
                  {THEME_LABELS[option.id]}
                </span>
                <CheckIcon
                  className={selected ? 'size-4 shrink-0 text-[var(--cf-primary)]' : 'size-4 shrink-0 opacity-0'}
                  aria-hidden="true"
                />
              </button>
            )
          })}
        </div>

        {colorTheme === DEFAULT_WEB_COLOR_THEME ? null : (
          <div className="flex justify-end border-t border-border pt-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              onClick={resetColorTheme}
            >
              <RotateCcwIcon aria-hidden="true" />
              {resetLabel}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
