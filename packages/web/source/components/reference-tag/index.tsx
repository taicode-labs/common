import * as React from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface ReferenceTagProps extends React.ComponentProps<'span'> {
  /** 用于 ID、Key 等机器可读引用 */
  readonly mono?: boolean
  /** 让标签在父容器内收缩，而不是撑破表格单元格 */
  readonly truncate?: boolean
  /** 用于派生稳定配色的业务 key；缺省时取 children 的文本 */
  readonly toneKey?: string
  /** 关闭自动配色，使用中性底色 */
  readonly neutral?: boolean
}

/**
 * 引用标签的调色板。
 *
 * 同一业务 key 永远落到同一个色相，换页、刷新、排序都不会变。
 * 颜色只表达「这是哪一个引用」，不承载成功 / 失败等语义。
 */
const referenceTones = [
  'bg-[var(--cf-info-soft)] text-[var(--cf-info)]',
  'bg-[var(--cf-success-soft)] text-[var(--cf-success)]',
  'bg-[var(--cf-warning-soft)] text-[var(--cf-warning)]',
  'bg-[var(--cf-brand-soft)] text-[var(--cf-brand-hover)]',
  'bg-[var(--cf-danger-soft)] text-[var(--cf-danger)]',
  'bg-[var(--cf-violet-soft)] text-[var(--cf-violet)]',
  'bg-[var(--cf-teal-soft)] text-[var(--cf-teal)]',
] as const

/** FNV-1a：短字符串分布均匀，且不依赖运行环境哈希实现 */
function hashString(value: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** 按 key 取稳定配色类名；调用方可以在自定义触发器上复用同一套色板 */
export function getReferenceTagToneClassName(key: string): string {
  return referenceTones[hashString(key) % referenceTones.length] ?? referenceTones[0]
}

/**
 * 数据引用标签：分类、模板、事件类型、用户与各类 ID 共用的读法。
 * 纯展示，不携带点击行为；需要复制时把 CopyableId 等内容放进来。
 */
export function ReferenceTag(props: ReferenceTagProps) {
  const { className, mono, truncate, toneKey, neutral, children, ...rest } = props
  const derivedKey = toneKey ?? (typeof children === 'string' || typeof children === 'number' ? String(children) : '')
  const toneClassName = neutral || !derivedKey
    ? 'bg-(--cf-surface-fill) text-foreground'
    : getReferenceTagToneClassName(derivedKey)

  return (
    <span
      data-slot="reference-tag"
      className={mergeClassNames(
        'inline-flex h-6 max-w-full items-center gap-1 rounded-(--radius-ui-sm) px-2 align-middle text-ui-xs font-medium whitespace-nowrap',
        toneClassName,
        mono && 'font-mono tracking-[-0.01em]',
        truncate && 'min-w-0 overflow-hidden',
        className,
      )}
      {...rest}
    >
      {truncate ? <span className="min-w-0 truncate">{children}</span> : children}
    </span>
  )
}
