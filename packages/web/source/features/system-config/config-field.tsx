import { useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { Input } from '../../ui/input.js'
import { Label } from '../../ui/label.js'
import { Switch } from '../../ui/switch.js'
import { Textarea } from '../../ui/textarea.js'
import type { ConfigFieldKind } from './types.js'

export interface ConfigFieldProps {
  readonly id: string
  readonly label: ReactNode
  readonly kind: ConfigFieldKind
  readonly value: unknown
  readonly onChange: (value: string | number | string[] | boolean | undefined) => void
  readonly placeholder?: string
  readonly hint?: ReactNode
  readonly min?: number
  readonly max?: number
  readonly disabled?: boolean
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
 * 系统配置的通用字段。
 *
 * 业务仍然决定字段路径、校验和提交载荷；这里只统一输入控件的外观与值转换。
 */
export function ConfigField(props: ConfigFieldProps) {
  const {
    id,
    label,
    kind,
    value,
    onChange,
    placeholder,
    hint,
    min,
    max,
    disabled = false,
  } = props

  if (kind === 'boolean') {
    return (
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={id}>{label}</Label>
          <Switch
            id={id}
            checked={value === true}
            disabled={disabled}
            onCheckedChange={next => onChange(next)}
          />
        </div>
        {hint === undefined ? null : <p className="text-ui-2xs text-muted-foreground">{hint}</p>}
      </div>
    )
  }

  if (kind === 'string-list') {
    return (
      <StringListField
        id={id}
        label={label}
        value={asStringList(value)}
        hint={hint}
        disabled={disabled}
        onChange={onChange}
      />
    )
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={kind === 'password' ? 'password' : kind === 'number' ? 'number' : kind === 'url' ? 'url' : 'text'}
        min={min}
        max={max}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete={kind === 'password' ? 'new-password' : undefined}
        value={kind === 'number'
          ? (typeof value === 'number' ? value : '')
          : (typeof value === 'string' ? value : '')}
        onChange={(event) => {
          if (kind === 'number') {
            onChange(event.target.value === '' ? undefined : Number(event.target.value))
            return
          }
          onChange(event.target.value)
        }}
      />
      {hint === undefined ? null : <p className="text-ui-2xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function StringListField(props: {
  readonly id: string
  readonly label: ReactNode
  readonly value: readonly string[]
  readonly hint?: ReactNode
  readonly disabled: boolean
  readonly onChange: (value: string[]) => void
}) {
  const { id, label, value, hint, disabled, onChange } = props
  const serialized = value.join('\n')
  const lastSerializedRef = useRef(serialized)
  const [text, setText] = useState(serialized)

  // 外部值变化时同步文本；用户输入产生的值变化不会覆盖正在输入的换行。
  if (lastSerializedRef.current !== serialized) {
    lastSerializedRef.current = serialized
    setText(serialized)
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={text}
        disabled={disabled}
        spellCheck={false}
        placeholder="one.example.com"
        onChange={(event) => {
          const nextText = event.target.value
          const nextValue = nextText
            .split('\n')
            .map(item => item.trim())
            .filter(Boolean)
          setText(nextText)
          lastSerializedRef.current = nextValue.join('\n')
          onChange(nextValue)
        }}
      />
      {hint === undefined ? null : <p className="text-ui-2xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
