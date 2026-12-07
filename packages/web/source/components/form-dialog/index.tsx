import { useId, type ReactNode } from 'react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'

const messages = {
  'zh-CN': { submit: '提交', cancel: '取消' },
  'en-US': { submit: 'Submit', cancel: 'Cancel' },
}
import { Button } from '../../ui/button.js'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js'
import { LoadingButton } from '../loading-button/index.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

const WIDTH: Record<NonNullable<FormDialogProps['size']>, string> = {
  sm: 'sm:max-w-(--dialog-width-sm)',
  md: 'sm:max-w-(--dialog-width-md)',
  lg: 'sm:max-w-(--dialog-width-lg)',
  xl: 'sm:max-w-(--dialog-width-xl)',
  '2xl': 'sm:max-w-(--dialog-width-2xl)',
}

export interface FormDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly children: ReactNode
  /** 表单提交；返回 Promise 时按钮自动进入 loading */
  readonly onSubmit?: () => void | Promise<void>
  readonly submitText?: string
  readonly cancelText?: string
  readonly loading?: boolean
  readonly submitDisabled?: boolean
  readonly size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  /** 自定义底部操作区；不传时渲染标准取消 / 提交 */
  readonly footer?: ReactNode
  readonly className?: string
  readonly bodyClassName?: string
}

/**
 * 标准表单弹窗：header / body padding / footer 与宽度全部由组件决定。
 *
 * 业务只写字段，不再自己拼 DialogContent，避免出现输入框顶到边、按钮尺寸不齐。
 */
export function FormDialog(props: FormDialogProps) {
  const {
    open,
    onOpenChange,
    title,
    description,
    children,
    onSubmit,
    submitText,
    cancelText,
    loading = false,
    submitDisabled = false,
    size = 'md',
    footer,
    className,
    bodyClassName,
  } = props
  const t = useTranslate(messages)
  const formId = `common-form-dialog-${useId()}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={mergeClassNames(WIDTH[size], className)}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description !== undefined && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          id={formId}
          className="contents"
          onSubmit={(event) => {
            event.preventDefault()
            void onSubmit?.()
          }}
        >
          <DialogBody className={bodyClassName}>{children}</DialogBody>
        </form>
        <DialogFooter>
          {footer ?? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                {cancelText ?? t('cancel')}
              </Button>
              {onSubmit !== undefined && (
                <LoadingButton
                  as={Button}
                  type="submit"
                  form={formId}
                  size="sm"
                  loading={loading}
                  disabled={submitDisabled}
                >
                  {submitText ?? t('submit')}
                </LoadingButton>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
