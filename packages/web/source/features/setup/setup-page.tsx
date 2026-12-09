import { useMemo, useState } from 'react'
import {
  buildSetupDefaultValues,
  readSetupPath,
  setupIssuePathKey,
  validateSetupManifest,
  writeSetupPath,
} from '@taicode/common-base'

import { Field, FieldError } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { NativeSelect, NativeSelectOption } from '../../ui/native-select.js'
import { Switch } from '../../ui/switch.js'
import { Textarea } from '../../ui/textarea.js'
import { describeSetupIssue } from './issue-text.js'
import { SetupTemplate } from './template.js'
import { useSetupCheck } from './use-setup-check.js'

import type {
  SetupCheckRequest,
  SetupCheckResult,
  SetupField,
  SetupIssue,
  SetupManifest,
} from '@taicode/common-base'
import type { SetupTranslate } from './issue-text.js'
import type { SetupTemplateTexts } from './template.js'

export interface SetupPageProps {
  /** 由服务端 setup 接口返回的表单清单 */
  readonly manifest: SetupManifest
  readonly check: (request: SetupCheckRequest<Record<string, unknown>>) => Promise<SetupCheckResult>
  readonly submit: (values: Record<string, unknown>) => Promise<void> | void
  readonly translate?: SetupTranslate
  readonly onSuccess?: () => void
  readonly onError?: (error: unknown) => void
  readonly texts?: Partial<SetupTemplateTexts>
  readonly className?: string
}

/**
 * 由 manifest 驱动的完整 setup 页面。
 *
 * 服务端声明分区与字段，common 负责渲染、本地校验、检查与提交闸门。
 * 特殊交互（例如对象存储探针）仍可直接组合 `SetupTemplate` 手写，不必迁就这里。
 */
export function SetupPage(props: SetupPageProps) {
  const { manifest, check, submit, translate, onSuccess, onError, texts, className } = props

  const [values, setValues] = useState<Record<string, unknown>>(() => buildSetupDefaultValues(manifest))
  const [localIssues, setLocalIssues] = useState<readonly SetupIssue[]>([])
  const [submitting, setSubmitting] = useState(false)

  const checkState = useSetupCheck({ values, run: check })

  const text = useMemo(
    () => (key: string | undefined, fallback: string | undefined): string => {
      if (key === undefined) return fallback ?? ''
      return translate?.(key, fallback ?? key) ?? fallback ?? key
    },
    [translate],
  )

  const issues = useMemo(() => {
    const merged = new Map<string, SetupIssue>()
    for (const issue of [...localIssues, ...checkState.issues]) {
      const key = `${setupIssuePathKey(issue.path)}:${issue.code}`
      if (!merged.has(key)) merged.set(key, issue)
    }
    return [...merged.values()]
  }, [localIssues, checkState.issues])

  const canSubmit = localIssues.length === 0 && checkState.canSubmit

  const updateField = (field: SetupField, raw: unknown): void => {
    setValues(previous => writeSetupPath(previous, field.path, normalizeValue(field.kind, raw)))
    setLocalIssues(previous => previous.filter(issue => setupIssuePathKey(issue.path) !== setupIssuePathKey(field.path)))
  }

  const runCheck = async (): Promise<void> => {
    const local = validateSetupManifest(manifest, values)
    setLocalIssues(local)
    if (local.length > 0) {
      checkState.invalidate()
      return
    }
    await checkState.check()
  }

  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit || submitting) return

    const local = validateSetupManifest(manifest, values)
    if (local.length > 0) {
      setLocalIssues(local)
      return
    }

    setSubmitting(true)
    try {
      await submit(values)
      onSuccess?.()
    } catch (cause) {
      onError?.(cause)
    } finally {
      setSubmitting(false)
    }
  }

  const sections = manifest.sections.map((section) => ({
    key: section.key,
    title: text(section.titleKey, section.title),
    description: section.description === undefined && section.descriptionKey === undefined
      ? undefined
      : text(section.descriptionKey, section.description),
    children: (
      <div className={section.fields.every(field => field.kind === 'number') ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'}>
        {section.fields.map(field => (
          <SetupFieldControl
            key={setupIssuePathKey(field.path)}
            field={field}
            value={readSetupPath(values, field.path)}
            issue={issues.find(issue => setupIssuePathKey(issue.path) === setupIssuePathKey(field.path))}
            disabled={submitting}
            text={text}
            translate={translate}
            onChange={next => updateField(field, next)}
          />
        ))}
      </div>
    ),
  }))

  const mergedTexts: Partial<SetupTemplateTexts> = {
    ...texts,
    ...(manifest.submitLabel === undefined
      ? {}
      : { submit: text(manifest.submitLabelKey, manifest.submitLabel) }),
  }

  return (
    <SetupTemplate
      className={className}
      title={text(manifest.titleKey, manifest.title)}
      description={manifest.description === undefined && manifest.descriptionKey === undefined
        ? undefined
        : text(manifest.descriptionKey, manifest.description)}
      badge={manifest.badge === undefined && manifest.badgeKey === undefined
        ? undefined
        : text(manifest.badgeKey, manifest.badge)}
      sections={sections}
      status={checkState.status}
      issues={issues}
      canSubmit={canSubmit}
      submitting={submitting}
      onCheck={() => void runCheck()}
      onSubmit={() => void handleSubmit()}
      texts={mergedTexts}
      renderIssue={issue => describeSetupIssue(issue, translate)}
    />
  )
}

interface SetupFieldControlProps {
  readonly field: SetupField
  readonly value: unknown
  readonly issue: SetupIssue | undefined
  readonly disabled: boolean
  readonly text: (key: string | undefined, fallback: string | undefined) => string
  readonly translate: SetupTranslate | undefined
  readonly onChange: (value: unknown) => void
}

function SetupFieldControl(props: SetupFieldControlProps) {
  const { field, value, issue, disabled, text, translate, onChange } = props
  const invalid = issue?.severity === 'error'
  const label = text(field.labelKey, field.label)
  const placeholder = text(field.placeholderKey, field.placeholder)
  const description = field.description === undefined && field.descriptionKey === undefined
    ? undefined
    : text(field.descriptionKey, field.description)

  return (
    <Field data-invalid={invalid || undefined}>
      <Field.Label>{label}</Field.Label>
      {renderControl()}
      {description === undefined ? null : (
        <p className="text-ui-xs leading-5 text-muted-foreground">{description}</p>
      )}
      <FieldError errors={issue === undefined ? [] : [{ message: describeSetupIssue(issue, translate) }]} />
    </Field>
  )

  function renderControl() {
    const shared = {
      'aria-invalid': invalid || undefined,
      disabled,
    } as const

    switch (field.kind) {
      case 'number':
        return (
          <Input
            {...shared}
            type="number"
            value={typeof value === 'number' ? String(value) : ''}
            placeholder={placeholder}
            onChange={event => onChange(event.target.value === '' ? '' : Number(event.target.value))}
          />
        )

      case 'password':
      case 'url':
      case 'text':
        return (
          <Input
            {...shared}
            type={field.kind === 'password' ? 'password' : field.kind === 'url' ? 'url' : 'text'}
            value={typeof value === 'string' ? value : ''}
            placeholder={placeholder}
            onChange={event => onChange(event.target.value)}
          />
        )

      case 'textarea':
        return (
          <Textarea
            {...shared}
            value={typeof value === 'string' ? value : ''}
            placeholder={placeholder}
            onChange={event => onChange(event.target.value)}
          />
        )

      case 'switch':
        return (
          <Switch
            checked={value === true}
            disabled={disabled}
            onCheckedChange={checked => onChange(checked)}
          />
        )

      case 'select':
        return (
          <NativeSelect
            {...shared}
            className="w-full"
            value={typeof value === 'string' ? value : ''}
            onChange={event => onChange(event.target.value)}
          >
            {(field.options ?? []).map(option => (
              <NativeSelectOption key={option.value} value={option.value}>
                {text(option.labelKey, option.label)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )
    }
  }
}

function normalizeValue(kind: SetupField['kind'], raw: unknown): unknown {
  if (kind === 'switch') return raw === true
  if (kind === 'number') return typeof raw === 'number' ? raw : ''
  return typeof raw === 'string' ? raw : String(raw ?? '')
}
