import type { ReactNode } from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

export type StatusTextTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral'

const toneColor: Record<StatusTextTone, string> = {
  success: 'var(--success)',
  danger: 'var(--destructive)',
  warning: 'var(--warning)',
  info: 'var(--primary)',
  neutral: 'var(--cf-line-overlay-strong)',
}

export interface StatusTextProps {
  tone: StatusTextTone
  children: ReactNode
  /** 表格行内默认使用 md；需要更紧凑时显式选择 */
  size?: 'xs' | 'sm' | 'md'
  /** 失败/告警状态使用彩色文字；正常状态保持正文色 + 彩色圆点 */
  emphasize?: boolean
  className?: string
}

const sizeClass = {
  xs: 'text-ui-xs',
  sm: 'text-ui-sm',
  md: 'text-ui-md',
} as const

/**
 * Cloudflare 风格的状态标记：彩色小圆点 + 文本。
 *
 * 表格状态用圆点承载颜色，文字保持可读的正文色；只有错误状态
 * 才把文字一起染色，避免整张表出现一排高饱和色块。
 */
export function StatusText(props: StatusTextProps) {
  const { tone, children, size = 'md', emphasize = tone === 'danger', className } = props

  return (
    <span className={mergeClassNames('inline-flex items-center gap-1.5', sizeClass[size], className)}>
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: toneColor[tone] }}
        aria-hidden="true"
      />
      <span className={emphasize ? undefined : 'text-foreground'} style={emphasize ? { color: toneColor[tone] } : undefined}>
        {children}
      </span>
    </span>
  )
}
