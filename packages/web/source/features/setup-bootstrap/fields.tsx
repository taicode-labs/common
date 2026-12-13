import { useState } from 'react'
import { Eye, EyeOff, Lock, type LucideIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'
import { Field, FieldError } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

const messages = {
  'zh-CN': {
    show_password: '显示密码',
    hide_password: '隐藏密码',
  },
  'en-US': {
    show_password: 'Show password',
    hide_password: 'Hide password',
  },
} as const

export interface SetupBootstrapTextFieldProps {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly error?: string
  readonly disabled?: boolean
  readonly autoComplete?: string
  readonly placeholder?: string
  readonly icon?: LucideIcon
}

/**
 * 初始化表单里的单行字段。
 *
 * 统一标签、图标、错误位置与输入高度；字段名、校验和值仍由业务掌控。
 */
export function SetupBootstrapTextField(props: SetupBootstrapTextFieldProps) {
  const {
    id,
    label,
    value,
    onChange,
    error,
    disabled = false,
    autoComplete,
    placeholder,
    icon: Icon,
  } = props
  const invalid = error !== undefined

  return (
    <Field data-invalid={invalid || undefined}>
      <div className="relative">
        {Icon === undefined ? null : (
          <Icon
            className={mergeClassNames(
              'pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
              invalid && 'text-destructive',
            )}
            aria-hidden="true"
          />
        )}
        <Input
          id={id}
          type="text"
          autoComplete={autoComplete}
          aria-label={label}
          placeholder={placeholder ?? label}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={Icon === undefined ? 'h-11' : 'h-11 pl-10'}
          value={value}
          disabled={disabled}
          onChange={event => onChange(event.target.value)}
        />
      </div>
      <FieldError id={`${id}-error`} errors={error === undefined ? [] : [{ message: error }]} />
    </Field>
  )
}

export interface SetupBootstrapPasswordFieldProps {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly error?: string
  readonly disabled?: boolean
  readonly autoComplete?: string
  readonly icon?: LucideIcon
  readonly showPasswordLabel?: string
  readonly hidePasswordLabel?: string
}

/** 带显隐切换的密码字段，和单行字段共用同一套样式与错误呈现。 */
export function SetupBootstrapPasswordField(props: SetupBootstrapPasswordFieldProps) {
  const {
    id,
    label,
    value,
    onChange,
    error,
    disabled = false,
    autoComplete,
    icon: Icon = Lock,
    showPasswordLabel,
    hidePasswordLabel,
  } = props
  const t = useTranslate(messages)
  const [visible, setVisible] = useState(false)
  const invalid = error !== undefined
  const showLabel = showPasswordLabel ?? t('show_password')
  const hideLabel = hidePasswordLabel ?? t('hide_password')

  return (
    <Field data-invalid={invalid || undefined}>
      <div className="relative">
        <Icon
          className={mergeClassNames(
            'pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
            invalid && 'text-destructive',
          )}
          aria-hidden="true"
        />
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          aria-label={label}
          placeholder={label}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className="h-11 px-10"
          value={value}
          disabled={disabled}
          onChange={event => onChange(event.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          aria-label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
          disabled={disabled}
          onClick={() => setVisible(current => !current)}
        >
          {visible
            ? <EyeOff className="size-4" aria-hidden="true" />
            : <Eye className="size-4" aria-hidden="true" />}
        </Button>
      </div>
      <FieldError id={`${id}-error`} errors={error === undefined ? [] : [{ message: error }]} />
    </Field>
  )
}
