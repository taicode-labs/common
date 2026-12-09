import * as React from 'react'
import { CheckIcon, ChevronDownIcon, CopyIcon } from 'lucide-react'

import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

const copyMessages = {
  'zh-CN': { copy: '复制', copied: '已复制' },
  'en-US': { copy: 'Copy', copied: 'Copied' },
} as const

/** 引用详情中的一行字段 */
export interface ReferenceTagDetailField {
  readonly label: string
  readonly value: React.ReactNode
  /** 机器可读的值使用等宽字体 */
  readonly mono?: boolean
}

/** 引用详情：标签本身是触发器，点击后展示被引用对象的信息 */
export interface ReferenceTagDetail {
  /** 详情标题，缺省时使用标签文本 */
  readonly title?: React.ReactNode
  /** 副标题 / 说明 */
  readonly description?: React.ReactNode
  readonly fields?: readonly ReferenceTagDetailField[]
  /** 字段区之后的富内容，例如只读 JSON、Markdown 说明或自定义详情 */
  readonly content?: React.ReactNode
  /** 富内容容器的附加样式 */
  readonly contentClassName?: string
  /** 详情浮层宽度；复杂内容可以覆盖默认的 `w-80` */
  readonly widthClassName?: string
  /** 需要复制到剪贴板的原始值 */
  readonly copyValue?: string
  /** 复制按钮文案 */
  readonly copyLabel?: string
  /** 追加到操作区左侧的动作（例如「管理用户」跳转） */
  readonly leadingActions?: React.ReactNode
  /** 附加操作（例如「查看详情」跳转） */
  readonly actions?: React.ReactNode
}

export interface ReferenceTagProps extends Omit<React.ComponentProps<'span'>, 'ref'> {
  /** 用于 ID、Key 等机器可读引用 */
  readonly mono?: boolean
  /** 让标签在父容器内收缩，而不是撑破表格单元格 */
  readonly truncate?: boolean
  /** 用于派生稳定配色的业务 key；缺省时取 children 的文本 */
  readonly toneKey?: string
  /** 关闭自动配色，使用中性底色 */
  readonly neutral?: boolean
  /**
   * 引用详情。提供后标签自动获得交互能力：
   * 点击弹出详情卡片，并可复制引用值。
   */
  readonly detail?: ReferenceTagDetail
  /** 详情浮层打开 / 关闭回调，业务侧可在此按需拉取引用对象详情 */
  readonly onOpenChange?: (open: boolean) => void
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
 * 为引用 key 生成可扩展的颜色变量。
 *
 * 原先只从 7 个语义色里取模，表格稍多就会出现大量不同 key 共用同一种颜色。
 * 现在用 key 的稳定哈希生成色相、彩度和明度，并交给 `.reference-tone`
 * 根据浅色 / 深色主题合成可读的前景与底色。
 */
export function getReferenceTagToneStyle(key: string): React.CSSProperties {
  const hash = hashString(key)
  const hue = hash % 360
  const chroma = 0.14 + ((hash >>> 7) % 5) * 0.018
  const lightness = 0.36 + ((hash >>> 12) % 4) * 0.012
  return {
    '--reference-tone': `oklch(${lightness} ${chroma} ${hue})`,
  } as React.CSSProperties
}

/**
 * 数据引用标签：分类、模板、事件类型、用户与各类 ID 共用的读法。
 *
 * 默认纯展示；传入 `detail` 后升级为可交互引用（点击查看详情、复制原始值）。
 * 这是「引用类型可交互」的统一基础件，业务侧不再各自实现弹层。
 */
export function ReferenceTag(props: ReferenceTagProps) {
  const { className, mono, truncate, toneKey, neutral, detail, onOpenChange, children, style, ...rest } = props
  const derivedKey = toneKey ?? (typeof children === 'string' || typeof children === 'number' ? String(children) : '')
  const toneClassName = neutral || !derivedKey
    ? 'bg-(--cf-surface-fill) text-foreground'
    : 'reference-tone'
  const toneStyle = neutral || !derivedKey ? undefined : getReferenceTagToneStyle(derivedKey)
  const rootStyle = toneStyle ? { ...toneStyle, ...style } : style

  const tagClassName = mergeClassNames(
    'inline-flex h-6 max-w-full items-center gap-1 rounded-(--radius-ui-sm) px-2 align-middle text-ui-xs font-medium whitespace-nowrap',
    toneClassName,
    mono && 'font-mono tracking-[-0.01em]',
    truncate && 'min-w-0 overflow-hidden',
    className,
  )

  const content = truncate ? <span className="min-w-0 truncate">{children}</span> : children

  if (!detail) {
    return (
      <span data-slot="reference-tag" className={tagClassName} style={rootStyle} {...rest}>
        {content}
      </span>
    )
  }

  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="reference-tag"
          className={mergeClassNames(
            tagClassName,
            'group cursor-pointer outline-none transition-[filter,box-shadow] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background dark:hover:brightness-110',
          )}
          style={rootStyle}
          {...rest}
        >
          {content}
          <ChevronDownIcon
            className="size-3 shrink-0 opacity-45 transition-transform group-data-[state=open]:rotate-180"
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={8}
        className={mergeClassNames(
          detail.widthClassName ?? 'w-80',
          'gap-2.5 p-3.5',
        )}
      >
        <div className="min-w-0">
          <p className="truncate text-ui-sm font-semibold text-foreground">
            {detail.title ?? children}
          </p>
          {detail.description && (
            <p className="mt-0.5 text-ui-xs leading-5 text-muted-foreground">{detail.description}</p>
          )}
        </div>
        {detail.fields && detail.fields.length > 0 && (
          <dl className="space-y-1.5 rounded-(--radius-ui-sm) bg-(--cf-surface-recessed) px-2.5 py-2">
            {detail.fields.map(field => (
              <div key={field.label} className="flex items-start justify-between gap-3 text-ui-xs">
                <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
                <dd
                  className={mergeClassNames(
                    'min-w-0 text-right text-foreground',
                    field.mono ? 'truncate font-mono' : 'break-all',
                  )}
                  title={field.mono && typeof field.value === 'string' ? field.value : undefined}
                >
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {detail.content && (
          <div className={mergeClassNames('min-w-0', detail.contentClassName)}>
            {detail.content}
          </div>
        )}
        {(detail.copyValue || detail.actions || detail.leadingActions) && (
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">{detail.leadingActions}</div>
            <div className="flex shrink-0 items-center gap-1.5">
              {detail.copyValue && <ReferenceCopyButton value={detail.copyValue} label={detail.copyLabel} />}
              {detail.actions}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

interface ReferenceCopyButtonProps {
  readonly value: string
  readonly label?: string
}

function ReferenceCopyButton(props: ReferenceCopyButtonProps) {
  const { label, value } = props
  const t = useTranslate(copyMessages)
  const [copied, setCopied] = React.useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // 剪贴板不可用时保持静默，避免打断阅读
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex h-7 items-center gap-1.5 rounded-(--radius-ui-sm) px-2 text-ui-xs text-muted-foreground outline-none transition-colors hover:bg-(--cf-surface-fill) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {copied ? <CheckIcon className="size-3.5" aria-hidden="true" /> : <CopyIcon className="size-3.5" aria-hidden="true" />}
      {copied ? t('copied') : (label ?? t('copy'))}
    </button>
  )
}
