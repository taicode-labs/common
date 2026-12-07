import * as React from 'react'
import { CheckIcon, CopyIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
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
  const [copied, setCopied] = React.useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      onCopied?.()
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Button
      type="button"
      {...buttonProps}
      aria-label={copied ? (copiedLabel ?? t('copied')) : (label ?? t('copy'))}
      title={copied ? (copiedLabel ?? t('copied')) : (label ?? t('copy'))}
      className={mergeClassNames(iconOnly && 'px-0', className)}
      onClick={(event) => {
        buttonProps.onClick?.(event)
        void handleCopy()
      }}
    >
      {copied
        ? <CheckIcon className="size-4" aria-hidden="true" />
        : <CopyIcon className="size-4" aria-hidden="true" />}
      {!iconOnly && (
        children ?? (copied ? (copiedLabel ?? t('copied')) : (label ?? t('copy')))
      )}
    </Button>
  )
}
