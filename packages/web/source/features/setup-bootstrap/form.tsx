import { useState, type FormEvent, type ReactNode } from 'react'

import { LoadingButton } from '../../components/loading-button/index.js'
import { Button } from '../../ui/button.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

const messages = {
  'zh-CN': {
    submit_error: '提交失败，请重试',
  },
  'en-US': {
    submit_error: 'Submission failed. Please try again.',
  },
} as const

export type SetupBootstrapFieldErrors<TValues extends Record<string, unknown>> = Partial<
  Record<keyof TValues, string>
>

export interface SetupBootstrapFormContext<TValues extends Record<string, unknown>> {
  readonly values: TValues
  readonly errors: SetupBootstrapFieldErrors<TValues>
  readonly submitting: boolean
  readonly disabled: boolean
  readonly setValue: <TKey extends keyof TValues>(key: TKey, value: TValues[TKey]) => void
  readonly setError: (key: keyof TValues, message: string | undefined) => void
}

export interface SetupBootstrapFormProps<TValues extends Record<string, unknown>> {
  readonly initialValues: TValues
  /** 返回字段错误；返回空对象才继续提交 */
  readonly validate?: (values: TValues) => SetupBootstrapFieldErrors<TValues>
  readonly submit: (values: TValues) => Promise<void> | void
  readonly onSuccess?: (values: TValues) => Promise<void> | void
  readonly onError?: (error: unknown) => void
  readonly submitLabel: string
  readonly submittingLabel?: string
  readonly submitErrorText?: string
  readonly children: ReactNode | ((context: SetupBootstrapFormContext<TValues>) => ReactNode)
  readonly className?: string
}

/**
 * 初始化表单的通用容器。
 *
 * 它只持有值、字段错误、提交错误和提交态，字段由调用方通过 render prop 组装。
 * 这样标准管理员账号和业务自己的初始化项可以共用同一套提交、错误与按钮行为。
 */
export function SetupBootstrapForm<TValues extends Record<string, unknown>>(
  props: SetupBootstrapFormProps<TValues>,
) {
  const {
    initialValues,
    validate,
    submit,
    onSuccess,
    onError,
    submitLabel,
    submittingLabel,
    submitErrorText,
    children,
    className,
  } = props

  const t = useTranslate(messages)
  const [values, setValues] = useState<TValues>(initialValues)
  const [errors, setErrors] = useState<SetupBootstrapFieldErrors<TValues>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const setValue = <TKey extends keyof TValues>(key: TKey, value: TValues[TKey]): void => {
    setValues(previous => ({ ...previous, [key]: value }))
    setErrors(previous => {
      if (previous[key] === undefined) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
    setSubmitError(null)
  }

  const setError = (key: keyof TValues, message: string | undefined): void => {
    setErrors(previous => {
      if (message === undefined) {
        if (previous[key] === undefined) return previous
        const next = { ...previous }
        delete next[key]
        return next
      }
      return { ...previous, [key]: message }
    })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (submitting) return

    const nextErrors = validate?.(values) ?? {}
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitError(null)
    setSubmitting(true)
    try {
      await submit(values)
    } catch (cause) {
      setSubmitError(describeError(cause) || submitErrorText || t('submit_error'))
      onError?.(cause)
      setSubmitting(false)
      return
    }

    try {
      await onSuccess?.(values)
    } catch (cause) {
      onError?.(cause)
    } finally {
      setSubmitting(false)
    }
  }

  const context: SetupBootstrapFormContext<TValues> = {
    values,
    errors,
    submitting,
    disabled: submitting,
    setValue,
    setError,
  }

  return (
    <form
      noValidate
      onSubmit={event => void handleSubmit(event)}
      className={mergeClassNames('space-y-4', className)}
    >
      {typeof children === 'function' ? children(context) : children}

      {submitError === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {submitError}
        </p>
      )}

      <LoadingButton
        as={Button}
        type="submit"
        className="h-11 w-full"
        loading={submitting}
        loadingText={submittingLabel ?? submitLabel}
        disabled={submitting}
      >
        {submitLabel}
      </LoadingButton>
    </form>
  )
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim() !== '') return message
  }
  return ''
}
