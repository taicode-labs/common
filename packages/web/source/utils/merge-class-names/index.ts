import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * Tailwind Merge 默认把未知的 `text-*` 当成文字颜色。我们的字号工具类
 * (`text-ui-sm` 等) 会被组件 variants 里的 `text-foreground` 覆盖掉，
 * 最终回落成浏览器默认 16px。把 token 字号显式注册进 theme 后，
 * `text-ui-sm text-foreground` 才会正确保留为「字号 + 颜色」两组。
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        'ui-2xs',
        'ui-xs',
        'ui-sm',
        'ui-md',
        'ui-lg',
        'ui-xl',
        'ui-display-sm',
        'ui-display-md',
      ],
    },
  },
})

export function mergeClassNames(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
