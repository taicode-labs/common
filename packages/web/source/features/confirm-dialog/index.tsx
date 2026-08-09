import { type MouseEvent, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/alert-dialog.js'
import { buttonVariants } from '../../components/button.js'
import type { VariantProps } from 'class-variance-authority'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

interface ConfirmDialogProps {
  /** 是否打开对话框 */
  open: boolean
  /** 打开状态变化回调 */
  onOpenChange: (open: boolean) => void
  /** 对话框标题 */
  title: string
  /** 对话框描述 */
  description?: string | ReactNode
  /** 确认按钮文本 */
  confirmText?: string
  /** 取消按钮文本 */
  cancelText?: string
  /** 确认按钮变体 */
  variant?: VariantProps<typeof buttonVariants>['variant']
  /** 确认回调 */
  onConfirm: () => void | Promise<void>
  /** 是否正在执行（显示加载状态） */
  loading?: boolean
  /** 危险操作的影响范围提示 */
  impact?: ReactNode
  /** 设置后需要输入完全一致的短语才能确认 */
  confirmPhrase?: string
  /** 确认短语当前输入值 */
  confirmValue?: string
  /** 确认短语输入回调 */
  onConfirmValueChange?: (value: string) => void
  /** 确认短语输入标签模板 */
  confirmPhraseLabel?: (phrase: string) => string
  /** 加载中按钮文本 */
  loadingText?: string
}

/**
 * 统一的确认对话框组件
 */
export function ConfirmDialog(params: ConfirmDialogProps) {
  const {
    open,
    onOpenChange,
    title,
    description,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    variant = 'default',
    onConfirm,
    loading = false,
    impact,
    confirmPhrase,
    confirmValue = '',
    onConfirmValueChange,
    confirmPhraseLabel = (phrase) => `Type "${phrase}" to confirm`,
    loadingText = 'Processing...',
  } = params
  const phraseValid = !confirmPhrase || confirmValue === confirmPhrase
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className={mergeClassNames(variant === 'destructive' && 'flex items-center gap-2')}>
            {variant === 'destructive' && <AlertTriangle className="size-5 text-destructive" />}
            {title}
          </AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
          {impact && <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{impact}</div>}
          {confirmPhrase && onConfirmValueChange && (
            <div className="space-y-2 text-sm">
              <label htmlFor="confirm-phrase">{confirmPhraseLabel(confirmPhrase)}</label>
              <input id="confirm-phrase" value={confirmValue} onChange={event => onConfirmValueChange(event.target.value)} className="w-full rounded-md border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring" autoComplete="off" />
            </div>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>
            {cancelText}
          </AlertDialogCancel>
          <AlertDialogAction
            className={mergeClassNames(
              buttonVariants({ variant }),
              loading && 'opacity-50 cursor-not-allowed'
            )}
            onClick={(e: MouseEvent<HTMLButtonElement>) => {
              e.preventDefault()
              if (!loading) {
                onConfirm()
              }
            }}
            disabled={loading || !phraseValid}
          >
            {loading ? loadingText : confirmText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
