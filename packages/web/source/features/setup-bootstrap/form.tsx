import { useState, type FormEvent, type ReactNode } from 'react'

import { LoadingButton } from '../../components/loading-button/index.js'
import { Button } from '../../ui/button.js'
import { useAction, useErrorText } from '../../core/builtin/action/index.js'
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
    submitLabel,
    submittingLabel,
    submitErrorText,
    children,
    className,
  } = props

  const t = useTranslate(messages)
  const [values, setValues] = useState<TValues>(initialValues)
  const [errors, setErrors] = useState<SetupBootstrapFieldErrors<TValues>>({})
  const action = useAction({
    presentation: 'inline',
    run: async (nextValues: TValues) => {
      await submit(nextValues)
      await onSuccess?.(nextValues)
    },
  })
  const submitting = action.loading
  const submitError = useErrorText(action.error, submitErrorText ?? t('submit_error'))

  const setValue = <TKey extends keyof TValues>(key: TKey, value: TValues[TKey]): void => {
    setValues(previous => ({ ...previous, [key]: value }))
    setErrors(previous => {
      if (previous[key] === undefined) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
    action.reset()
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

    action.reset()
    await action.run(values)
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

      {submitError === '' ? null : (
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
