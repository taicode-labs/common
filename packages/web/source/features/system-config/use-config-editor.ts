import { useCallback, useMemo, useRef, useState } from 'react'

import { useAction } from '../../core/builtin/action/index.js'
import { systemConfigMessages } from './messages.js'
import type { ConfigPath, ConfigValueMode } from './types.js'
import {
  cloneConfigValue,
  formatConfigValue,
  parseConfigValue,
  writeConfigPath,
} from './values.js'

export interface UseConfigEditorOptions<TValue> {
  /** 服务端当前值；内容变化时会重建草稿与基线。 */
  readonly value: TValue
  /** 保存请求；失败时抛错，由标准错误运行时消费。 */
  readonly submit: (value: TValue) => Promise<void> | void
  /** 结构化 / JSON 两种模式共用的业务校验；返回文案表示不通过。 */
  readonly validate?: (
    value: TValue,
    context: { readonly mode: ConfigValueMode },
  ) => string | void | Promise<string | void>
  readonly onSuccess?: (value: TValue) => void
  readonly initialMode?: ConfigValueMode
  readonly invalidJsonText?: string
}

export interface UseConfigEditorResult<TValue> {
  readonly draft: TValue
  readonly mode: ConfigValueMode
  readonly jsonText: string
  readonly dirty: boolean
  readonly saving: boolean
  readonly error: unknown | null
  readonly setMode: (mode: ConfigValueMode) => void
  readonly setJsonText: (text: string) => void
  readonly replace: (value: TValue) => void
  readonly setPath: (path: ConfigPath, value: unknown) => void
  readonly reset: () => void
  readonly clearError: () => void
  /** 成功返回 true；校验或请求失败返回 false，错误保留在 `error`。 */
  readonly save: () => Promise<boolean>
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function describeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * 单个配置项的草稿与保存状态机。
 *
 * 字段仍由业务用 JSX 声明；这里只统一草稿克隆、路径写入、脏状态、结构化 / JSON
 * 模式切换、校验和提交错误。服务端返回新值时自动重置基线，但不会因为父组件普通
 * 重渲染而打断正在编辑的内容。
 */
export function useConfigEditor<TValue>(options: UseConfigEditorOptions<TValue>): UseConfigEditorResult<TValue> {
  const {
    value,
    submit,
    validate,
    onSuccess,
    initialMode = 'structured',
    invalidJsonText = systemConfigMessages['zh-CN'].invalidJson,
  } = options

  const valueKey = useMemo(() => formatConfigValue(value), [value])
  const baselineRef = useRef<TValue>(cloneConfigValue(value))
  const [draft, setDraft] = useState<TValue>(() => cloneConfigValue(value))
  const [mode, setModeState] = useState<ConfigValueMode>(initialMode)
  const [jsonText, setJsonTextState] = useState(() => formatConfigValue(value))
  const [renderedValueKey, setRenderedValueKey] = useState(valueKey)
  const [localError, setLocalError] = useState<unknown | null>(null)
  const {
    run: saveRequest,
    loading: saving,
    error: requestError,
    reset: resetRequest,
  } = useAction({ presentation: 'inline', run: submit })
  const error = localError ?? requestError

  // 服务端值变化时在渲染阶段重建草稿，避免弹窗先闪一帧旧配置。
  if (renderedValueKey !== valueKey) {
    const cloned = cloneConfigValue(value)
    setRenderedValueKey(valueKey)
    baselineRef.current = cloned
    setDraft(cloneConfigValue(cloned))
    setJsonTextState(formatConfigValue(cloned))
    setLocalError(null)
    resetRequest()
  }

  const draftKey = useMemo(() => formatConfigValue(draft), [draft])
  const dirty = draftKey !== formatConfigValue(baselineRef.current)

  const setPath = useCallback((path: ConfigPath, nextValue: unknown) => {
    setDraft((current) => {
      const next = cloneConfigValue(current)
      writeConfigPath(asRecord(next), path, nextValue)
      return next
    })
    setLocalError(null)
    resetRequest()
  }, [resetRequest])

  const replace = useCallback((nextValue: TValue) => {
    setDraft(cloneConfigValue(nextValue))
    setLocalError(null)
    resetRequest()
  }, [resetRequest])

  const setMode = useCallback((nextMode: ConfigValueMode) => {
    if (nextMode === mode) return
    if (nextMode === 'json') {
      setJsonTextState(formatConfigValue(draft))
      setModeState('json')
      setLocalError(null)
      resetRequest()
      return
    }

    try {
      const parsed = parseConfigValue(jsonText)
      setDraft(cloneConfigValue(parsed as TValue))
      setModeState('structured')
      setLocalError(null)
      resetRequest()
    } catch {
      setLocalError(new Error(invalidJsonText))
    }
  }, [draft, invalidJsonText, jsonText, mode, resetRequest])

  const setJsonText = useCallback((text: string) => {
    setJsonTextState(text)
    setLocalError(null)
    resetRequest()
  }, [resetRequest])

  const reset = useCallback(() => {
    const next = cloneConfigValue(baselineRef.current)
    setDraft(next)
    setJsonTextState(formatConfigValue(next))
    setLocalError(null)
    resetRequest()
  }, [resetRequest])

  const clearError = useCallback(() => {
    setLocalError(null)
    resetRequest()
  }, [resetRequest])

  const save = useCallback(async (): Promise<boolean> => {
    if (saving) return false

    let nextValue = draft
    if (mode === 'json') {
      try {
        nextValue = cloneConfigValue(parseConfigValue(jsonText) as TValue)
      } catch {
        const nextError = new Error(invalidJsonText)
        setLocalError(nextError)
        return false
      }
    }

    try {
      const validationMessage = await validate?.(nextValue, { mode })
      if (validationMessage !== undefined && validationMessage !== '') {
        const nextError = new Error(validationMessage)
        setLocalError(nextError)
        return false
      }
    } catch (cause) {
      const nextError = describeError(cause)
      setLocalError(nextError)
      return false
    }

    setLocalError(null)
    const result = await saveRequest(nextValue)
    if (!result.ok) return false

    baselineRef.current = cloneConfigValue(nextValue)
    setRenderedValueKey(formatConfigValue(nextValue))
    setDraft(cloneConfigValue(nextValue))
    setJsonTextState(formatConfigValue(nextValue))
    onSuccess?.(nextValue)
    return true
  }, [draft, invalidJsonText, jsonText, mode, onSuccess, saving, saveRequest, validate])

  return {
    draft,
    mode,
    jsonText,
    dirty,
    saving,
    error,
    setMode,
    setJsonText,
    replace,
    setPath,
    reset,
    clearError,
    save,
  }
}
