import * as React from 'react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

export type StatGroupProps = {
  /** 指标列数上限；实际列数按容器宽度取，窄卡片里不会强行撑开 */
  columns?: 2 | 3 | 4
  className?: string
  children: React.ReactNode
}

const columnClasses = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 @md:grid-cols-3',
  4: 'grid-cols-2 @md:grid-cols-3 @xl:grid-cols-4',
} as const

/**
 * 指标组
 *
 * 指标不是模块，是一组读数，因此不套卡片：每格只有淡灰底、标签、数字与可选图标，
 * 没有描边与阴影。页面里需要突出的数字都收敛到这里，卡片留给真正需要被单独点击的内容。
 *
 * 每一格各自带淡灰底、格与格之间留 8px：一整块连续灰底会把四五个读数压成一块色块，
 * 读数多了以后既分不清归属，也没法单独悬停。灰底块之间的空隙就是分列线。
 *
 * 灰底用的是**不透明的 `bg-muted`**，不是 `bg-muted/40`：亮色下页面与卡片同为纯白，
 * 半透明的淡灰叠在白卡上只剩 1% 差别，读数会与卡面糊成一片。
 *
 * 列数跟着容器宽度走而不是视口宽度：同一个组件放在整页（约 1100px）里是四列，
 * 放在侧栏卡片（约 300px）里自动退成两列，调用方不用为窄场景再写一遍断点。
 */
function StatGroup(params: StatGroupProps) {
  const { className, columns = 4, children } = params
  return (
    <div data-slot="stat-group" className="@container">
      <div className={mergeClassNames('grid gap-2', columnClasses[columns], className)}>
        {children}
      </div>
    </div>
  )
}

export type StatProps = {
  label: React.ReactNode
  value: React.ReactNode
  /** 读数口径或次要读数；完整内容留在 title 里 */
  hint?: string
  /**
   * 指标图标
   *
   * 一排灰块并排时，只有标签和数字的话每个块的形状完全一样，扫视时分不清谁是谁；
   * 图标签头那一行给出形状差异，读数本身保持纯数字不被装饰打断。
   */
  icon?: React.ComponentType<{ className?: string }>
  tone?: 'default' | 'warning' | 'success'
  /** 提供后整格可点击（例如「访问凭证」直接打开凭证抽屉） */
  onClick?: () => void
  className?: string
}

const toneClasses = {
  default: 'text-foreground',
  warning: 'text-amber-600 dark:text-amber-400',
  success: 'text-emerald-600 dark:text-emerald-400',
} as const

/**
 * 单个读数
 *
 * 三行结构固定：标签（11px 灰）→ 数字（18px 等宽）→ 口径（11px 更淡的灰）。
 * 数字用等宽字体并对齐数位，多行读数并排时小数点才会落在同一列。
 * 图标只出现在标签行，跟着标签一起当「这一格是什么」的指引，不参与数字排版。
 */
function Stat(params: StatProps) {
  const { label, value, hint, icon: Icon, tone = 'default', onClick, className } = params
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        {Icon !== undefined && <Icon className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className="block truncate text-[11px] leading-4 text-muted-foreground">{label}</span>
      </span>
      <span className={mergeClassNames('mt-0.5 block truncate font-mono text-lg leading-6 font-medium tracking-tight tabular-nums', toneClasses[tone])}>
        {value}
      </span>
      {hint !== undefined && <span className="mt-0.5 block truncate text-[11px] leading-4 text-muted-foreground" title={hint}>{hint}</span>}
    </>
  )

  if (onClick === undefined) {
    return (
      <div data-slot="stat" className={mergeClassNames('min-w-0 rounded-md bg-muted px-3 py-2.5', className)}>
        {content}
      </div>
    )
  }

  return (
    <button
      type="button"
      data-slot="stat"
      onClick={onClick}
      className={mergeClassNames('min-w-0 rounded-md bg-muted px-3 py-2.5 text-left transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40', className)}
    >
      {content}
    </button>
  )
}

export { Stat, StatGroup }
