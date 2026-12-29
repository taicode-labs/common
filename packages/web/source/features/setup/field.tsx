import type { ReactNode } from 'react'
import { getSetupIssuePathKey } from '@taicode/common-base'

import { Input } from '../../ui/input.js'
import { Label } from '../../ui/label.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import type { SetupIssue } from '@taicode/common-base'

export interface SetupFieldProps {
  /** 与 issue.path 对应；同时用作 DOM id 的后缀 */
  readonly path: readonly string[]
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly type?: 'text' | 'url' | 'password'
  readonly placeholder?: string
  readonly description?: string
  readonly required?: boolean
  readonly autoComplete?: string
  /** 已按 path 过滤好的字段级问题；不传则由组件按 path 自行过滤 */
  readonly issues?: readonly SetupIssue[]
  readonly renderIssue?: (issue: SetupIssue) => ReactNode
}

/**
 * 初始化表单的单个文本字段。
 *
 * 只统一标签、输入、说明与字段级问题的排版；字段是否出现、默认值和提交载荷仍由业务页面
 * 静态持有。`path` 必须与 `SetupIssue.path` 一致，错误才能落到正确字段。
 */
export function SetupField(props: SetupFieldProps) {
  const {
    path,
    label,
    value,
    onChange,
    type = 'text',
    placeholder,
    description,
    required = false,
    autoComplete,
    issues = [],
    renderIssue,
  } = props

  const fieldId = `setup-field-${getSetupIssuePathKey(path)}`
  const fieldIssues = issues.filter(issue => getSetupIssuePathKey(issue.path) === getSetupIssuePathKey(path))
  const errors = fieldIssues.filter(issue => issue.severity === 'error')
  const warnings = fieldIssues.filter(issue => issue.severity === 'warning')

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fieldId} className="text-ui-sm">
        {label}
        {required ? <span className="ml-0.5 text-destructive">*</span> : null}
      </Label>
      <Input
        id={fieldId}
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={errors.length > 0 || undefined}
        onChange={event => onChange(event.target.value)}
      />
      {description === undefined ? null : (
        <p className="text-ui-xs text-muted-foreground">{description}</p>
      )}
      {errors.map(issue => (
        <p key={`e-${issue.code}`} className="text-ui-xs text-destructive">
          {renderIssue ? renderIssue(issue) : issue.hint ?? issue.code}
        </p>
      ))}
      {warnings.map(issue => (
        <p
          key={`w-${issue.code}`}
          className={mergeClassNames('text-ui-xs text-(--cf-warning)')}
        >
          {renderIssue ? renderIssue(issue) : issue.hint ?? issue.code}
        </p>
      ))}
    </div>
  )
}
