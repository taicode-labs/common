import * as React from 'react'
import { CheckIcon, CopyIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useCopyToClipboard } from '../../hooks/use-copy-to-clipboard/index.js'
import { Button } from '../../ui/button.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

const messages = {
  'zh-CN': { copy: '复制', copied: '已复制' },
  'en-US': { copy: 'Copy', copied: 'Copied' },
}

export interface CopyButtonProps extends Omit<React.ComponentProps<typeof Button>, 'value'> {
  readonly value: string
  readonly label?: string
  readonly copiedLabel?: string
  readonly iconOnly?: boolean
  readonly onCopied?: () => void
}

/**
 * 统一复制动作。
 *
 * 表格里的可复制值优先使用 IdCell；页面级按钮或图标动作使用本组件，
 * 业务页面不再直接依赖剪贴板实现和第三方的 copy-to-clipboard。
 */
export function CopyButton(props: CopyButtonProps) {
  const {
    value,
    label,
    copiedLabel,
    iconOnly = false,
    onCopied,
    className,
    children,
    ...buttonProps
  } = props
  const t = useTranslate(messages)
  const { copied, copy } = useCopyToClipboard()

  return (
    <Button
      type="button"
      {...buttonProps}
      aria-label={copied ? (copiedLabel ?? t('copied')) : (label ?? t('copy'))}
      title={copied ? (copiedLabel ?? t('copied')) : (label ?? t('copy'))}
      className={mergeClassNames(iconOnly && 'px-0', className)}
      onClick={(event) => {
        buttonProps.onClick?.(event)
        void copy(value).then((succeeded) => {
          if (succeeded) onCopied?.()
        })
      }}
    >
      {copied
        ? <CheckIcon className="size-4 animate-in fade-in-0 zoom-in-75 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none" aria-hidden="true" />
        : <CopyIcon className="size-4 animate-in fade-in-0 zoom-in-75 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none" aria-hidden="true" />}
      {!iconOnly && (
        children ?? (copied ? (copiedLabel ?? t('copied')) : (label ?? t('copy')))
      )}
    </Button>
  )
}
