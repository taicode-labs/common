import { CheckIcon, CopyIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useCopyToClipboard } from '../../hooks/use-copy-to-clipboard/index.js'
import { ReferenceTag, type ReferenceTagDetail } from '../reference-tag/index.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { toShortId } from '@taicode/common-base/short-id'

const messages = {
  'zh-CN': { copy: '复制', copy_title: '点击复制', copied: '已复制' },
  'en-US': { copy: 'Copy', copy_title: 'Click to copy', copied: 'Copied' },
}

export interface IdCellProps {
  /** 完整 ID；复制时写入剪贴板的始终是这个值 */
  readonly value: string
  /** 覆盖默认短 ID 展示 */
  readonly displayValue?: string
  /**
   * `self`：当前数据自身的 ID，灰色可复制、不可引用；
   * `reference`：指向其他对象的引用，彩色并可打开详情。
   */
  readonly mode?: 'self' | 'reference'
  /** 引用模式下展示的文本，通常是用户名 / 事件名 */
  readonly label?: React.ReactNode
  /** 引用模式下的详情内容 */
  readonly detail?: ReferenceTagDetail
  readonly toneKey?: string
  readonly mono?: boolean
  /** 常显复制图标，适合没有 hover 提示的移动端入口或低密度摘要 */
  readonly showCopyIcon?: boolean
  readonly className?: string
  readonly onOpenChange?: (open: boolean) => void
}

/**
 * ID 单元格的统一读法。
 *
 * 自身数据 ID 没有可跳转目标，不应该按 key 派生彩色；它只需要可复制。
 * 引用 ID 才有交互，统一走 ReferenceTag 的详情弹层。
 */
export function IdCell(props: IdCellProps) {
  const {
    value,
    displayValue = toShortId(value),
    mode = 'self',
    label,
    detail,
    toneKey,
    mono = true,
    showCopyIcon = false,
    className,
    onOpenChange,
  } = props
  const t = useTranslate(messages)
  const { copied, copy } = useCopyToClipboard()

  if (mode === 'reference') {
    return (
      <ReferenceTag
        mono={mono}
        truncate
        toneKey={toneKey ?? value}
        detail={detail ?? { copyValue: value, copyLabel: t('copy') }}
        onOpenChange={onOpenChange}
        className={className}
      >
        {label ?? displayValue}
      </ReferenceTag>
    )
  }

  return (
    <button
      type="button"
      onClick={() => void copy(value)}
      aria-label={copied ? t('copied') : t('copy_title')}
      className={mergeClassNames(
        'group inline-flex h-6 max-w-40 items-center gap-1 rounded-(--radius-ui-sm) bg-(--cf-surface-fill) px-2 text-ui-xs font-medium text-foreground transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-110',
        mono && 'font-mono tracking-[-0.01em]',
        className,
      )}
    >
      <span className="min-w-0 truncate select-none">{displayValue}</span>
      {copied
        ? <CheckIcon className="size-3.5" />
        : (
          <CopyIcon
            className={showCopyIcon
              ? 'size-3 opacity-60 transition-opacity group-hover:opacity-100'
              : 'size-3 opacity-0 transition-opacity group-hover:opacity-60'}
          />
        )}
    </button>
  )
}
