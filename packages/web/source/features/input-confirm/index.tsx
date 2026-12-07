import React, { useCallback, useContext, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { LoadingButton } from '../../components/loading-button/index.js'
import { Button } from '../../ui/button.js'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js'
import { Input } from '../../ui/input.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'

const messages = {
  'zh-CN': {
    title: '确认操作',
    description: '请输入 “{value}” 以确认',
    cancel: '取消',
    confirm: '确认',
    mismatch: '输入内容不一致',
    fill: '快速填入',
  },
  'en-US': {
    title: 'Confirm action',
    description: 'Type "{value}" to confirm',
    cancel: 'Cancel',
    confirm: 'Confirm',
    mismatch: 'Input does not match',
    fill: 'Fill',
  },
}

type InputConfirmContextType = {
  resolve: (value: string, options?: InputConfirmOptions) => Promise<unknown>
  /** 需要确认时返回 true；用户取消时返回 false，页面无需处理 rejection */
  confirm: (value: string, options?: InputConfirmOptions) => Promise<boolean>
}

/** 单次确认可覆盖的文案，让业务侧按场景说明「这次要确认什么」 */
export interface InputConfirmOptions {
  title?: string
  /** 需要展示目标值时用 `{value}` 占位 */
  description?: string
  cancelText?: string
  confirmText?: string
  /** 输入不一致时的提示 */
  mismatchText?: string
  /** 「快速填入」按钮文案 */
  fillText?: string
}

type InputForm = {
  value: string
}

const InputConfirmContext = React.createContext<InputConfirmContextType | null>(null)

export interface InputConfirmProviderProps extends React.PropsWithChildren {
  /**
   * 标题文案
   */
  title?: string
  /**
   * 描述文案模板
   */
  description?: (value?: string) => string
  /**
   * 取消按钮文案
   */
  cancelText?: string
  /**
   * 确认按钮文案
   */
  confirmText?: string
  /**
   * 输入与目标值不一致时的提示
   */
  mismatchText?: string
  fillText?: string
}

export function InputConfirmProvider(props: InputConfirmProviderProps) {
  const t = useTranslate(messages)
  const {
    title = t('title'),
    description = (value) => t('description', { value: value ?? '' }),
    cancelText = t('cancel'),
    confirmText = t('confirm'),
    mismatchText = t('mismatch'),
    fillText = t('fill'),
    children,
  } = props
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<string>()
  const [options, setOptions] = useState<InputConfirmOptions>({})
  const rejectRef = useRef<((value: unknown) => void) | undefined>(undefined)
  const resolveRef = useRef<((value: unknown) => void) | undefined>(undefined)
  const form = useForm<InputForm>({ defaultValues: { value: '' } })

  const handleResolve = useCallback((value: string, nextOptions?: InputConfirmOptions) => {
    if (rejectRef.current != null || resolveRef.current != null) {
      throw new Error('There are previous confirmations that are not completed')
    }
    const promise = new Promise((resolve, reject) => {
      resolveRef.current = resolve
      rejectRef.current = reject
      setValue(value)
      setOptions(nextOptions ?? {})
      setOpen(true)
    })
    return promise
  }, [])

  const handleConfirm = useCallback(async (value: string, nextOptions?: InputConfirmOptions) => {
    try {
      await handleResolve(value, nextOptions)
      return true
    } catch {
      return false
    }
  }, [handleResolve])

  const clearPromiseRef = () => {
    rejectRef.current = undefined
    resolveRef.current = undefined
  }

  const handleClose = () => {
    rejectRef.current?.(undefined)
    clearPromiseRef()
    form.reset()
    setOptions({})
    setOpen(false)
  }

  const handleTry = useCallback((formData: InputForm) => {
    if (formData.value === value) {
      resolveRef.current?.(undefined)
      clearPromiseRef()
      form.reset()
      setOptions({})
      setOpen(false)
    }
  }, [value, form])

  const onSubmit = useCallback(() => {
    form.handleSubmit(handleTry)()
  }, [form, handleTry])

  const handleFill = useCallback(() => {
    if (value === undefined) return
    form.setValue('value', value, { shouldValidate: true, shouldDirty: true })
  }, [form, value])

  const mergedTitle = options.title ?? title
  const mergedDescription = options.description ?? description(value)
  const mergedCancelText = options.cancelText ?? cancelText
  const mergedConfirmText = options.confirmText ?? confirmText
  const typedValue = useWatch({ control: form.control, name: 'value' })
  const mismatch = typedValue.length > 0 && typedValue !== value

  return (
    <InputConfirmContext.Provider value={{ resolve: handleResolve, confirm: handleConfirm }}>
      <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {mergedTitle}
            </DialogTitle>
            <DialogDescription>
              {mergedDescription.split('{value}').map((part, index, parts) => (
                <span key={index}>
                  {part}
                  {index < parts.length - 1 && (
                    <code className="rounded bg-(--cf-surface-recessed) px-1 py-0.5 font-mono text-ui-xs text-foreground break-all">
                      {value}
                    </code>
                  )}
                </span>
              ))}
            </DialogDescription>
          </DialogHeader>
          <div className="w-full min-w-0 space-y-1.5 px-4 py-4">
            <div className="flex w-full min-w-0 items-center gap-2">
              <Input
                autoFocus
                className="min-w-0 flex-1 font-mono"
                aria-invalid={mismatch}
                {...form.register('value', { validate: v => v === value })}
              />
              <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={handleFill}>
                {options.fillText ?? fillText}
              </Button>
            </div>
            {mismatch && (
              <p className="text-ui-xs text-destructive">
                {options.mismatchText ?? mismatchText}
              </p>
            )}
          </div>
          <DialogFooter>
            <LoadingButton as={Button} variant="outline" onClick={handleClose}>
              {mergedCancelText}
            </LoadingButton>
            <Button
              disabled={!form.formState.isValid}
              onClick={onSubmit}
            >
              {mergedConfirmText}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {children}
    </InputConfirmContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useInputConfirm() {
  const ctx = useContext(InputConfirmContext)
  if (ctx == null) throw new Error('InputConfirm context not found')

  return ctx
}
