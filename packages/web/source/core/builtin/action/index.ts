import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { createErrorRuntime, isCancelledError } from '../errors/index.js'
import { useOptionalI18n } from '../i18n/index.js'
import { useOptionalRuntimeCore } from '../../design/router/runtime/context.js'

import type { ErrorPresentation } from '../errors/index.js'

export type WebActionPresentation = Exclude<ErrorPresentation, 'route'>

export interface WebActionOptions<T, Args extends unknown[]> {
  readonly run: (...args: Args) => T | Promise<T>
  /** 默认 `global`：未处理的错误由框架 toast；表单使用 `inline`。 */
  readonly presentation?: WebActionPresentation
}

export type WebActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: unknown }

export interface WebAction<T, Args extends unknown[]> {
  readonly loading: boolean
  /** 业务抛出的原始异常；没有错误时为 null。 */
  readonly error: unknown | null
  readonly data: T | undefined
  run(...args: Args): Promise<WebActionResult<T>>
  reset(): void
}

/**
 * 标准 UI 操作边界。
 *
 * 页面只处理成功后的业务流转；原始异常交给内核错误运行时消费，`run()` 不会向页面 reject。
 */
export function useAction<T, Args extends unknown[]>(
  options: WebActionOptions<T, Args>,
): WebAction<T, Args> {
  const core = useOptionalRuntimeCore()
  const fallbackErrors = useMemo(() => createErrorRuntime(), [])
  const errors = core?.errors ?? fallbackErrors
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown | null>(null)
  const [data, setData] = useState<T | undefined>(undefined)
  const mounted = useRef(true)
  const runIdRef = useRef(0)
  const { run: runAction, presentation = 'global' } = options
  const actionRef = useRef({ run: runAction, presentation })
  actionRef.current = { run: runAction, presentation }

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const reset = useCallback((): void => {
    runIdRef.current += 1
    setError(null)
    setData(undefined)
    setLoading(false)
  }, [])

  const run = useCallback(async (...args: Args): Promise<WebActionResult<T>> => {
    const runId = runIdRef.current + 1
    runIdRef.current = runId
    const current = actionRef.current
    setLoading(true)
    setError(null)

    try {
      const value = await current.run(...args)
      if (mounted.current && runId === runIdRef.current) {
        setData(value)
        setLoading(false)
      }
      return { ok: true, data: value }
    } catch (cause) {
      if (mounted.current && runId === runIdRef.current) {
        try {
          errors.report(cause, {
            source: 'action',
            presentation: current.presentation,
            ...(core?.router === undefined ? {} : { router: core.router }),
          })
        } catch {
          // 错误消费失败不能反过来让 action 拒绝；原始错误仍通过结果返回。
        }
      }
      if (mounted.current && runId === runIdRef.current) {
        setError(isCancelledError(cause) ? null : cause)
        setLoading(false)
      }
      return { ok: false, error: cause }
    }
  }, [core?.router, errors])

  return { loading, error, data, run, reset }
}

/**
 * 读取错误的当前语言文案。
 *
 * 返回值随 `useI18n()` 的 locale 更新；表单和局部区域不需要自己维护翻译逻辑。
 */
export function useErrorText(error: unknown, fallback?: string): string {
  const core = useOptionalRuntimeCore()
  const i18n = useOptionalI18n()
  const fallbackErrors = useMemo(() => createErrorRuntime(), [])
  const errors = core?.errors ?? fallbackErrors

  if (error === null || error === undefined) return ''
  const text = errors.format(error, i18n?.locale)
  return text.trim() === '' ? (fallback ?? '') : text
}
