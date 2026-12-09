import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  canonicalizeSetupValues,
  hasBlockingIssues,
} from '@taicode/common-base'

import type {
  SetupCheckMode,
  SetupCheckRequest,
  SetupCheckResult,
  SetupIssue,
} from '@taicode/common-base'

/**
 * 检查状态机：
 *
 * ```
 * idle ──检查──▶ checking ──▶ valid / invalid / failed
 *   ▲                              │
 *   └──────── 任一字段变更（stale）─┘
 * ```
 *
 * `stale` 是最容易漏掉的一环：用户检查通过后改了地址，按钮必须重新变灰。
 * 这里用规范化指纹兜住，页面不需要自己 watch 字段。
 */
export type SetupCheckStatus = 'idle' | 'checking' | 'valid' | 'invalid' | 'stale' | 'failed'

export interface UseSetupCheckOptions<TValues> {
  /** 当前表单值；每次渲染传入最新值即可（react-hook-form 的 `watch()` 结果） */
  readonly values: TValues
  /** 调用服务端的检查接口 */
  readonly run: (request: SetupCheckRequest<TValues>) => Promise<SetupCheckResult>
  readonly mode?: SetupCheckMode
  /** update 场景要检查的配置键子集 */
  readonly keys?: readonly string[]
  /** update 场景下密钥未改动时，让服务端读取库中旧值 */
  readonly useStoredSecrets?: boolean
  readonly onResult?: (result: SetupCheckResult) => void
  readonly onError?: (error: unknown) => void
}

export interface UseSetupCheckResult {
  readonly status: SetupCheckStatus
  readonly checking: boolean
  readonly result: SetupCheckResult | null
  readonly error: unknown
  readonly issues: readonly SetupIssue[]
  /** 唯一提交闸门：检查通过、且检查后值没有变化 */
  readonly canSubmit: boolean
  readonly check: () => Promise<SetupCheckResult | null>
  /** 手动作废上一次结论（例如切换了编辑对象） */
  readonly invalidate: () => void
}

export function useSetupCheck<TValues>(options: UseSetupCheckOptions<TValues>): UseSetupCheckResult {
  const { values, run, mode = 'initialize', keys, useStoredSecrets, onResult, onError } = options

  const [status, setStatus] = useState<SetupCheckStatus>('idle')
  const [result, setResult] = useState<SetupCheckResult | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [checking, setChecking] = useState(false)

  /** 并发检查只认最后一次；旧请求返回时直接丢弃 */
  const runIdRef = useRef(0)
  /** 上一次检查通过时，被检查值的指纹 */
  const checkedFingerprintRef = useRef<string | null>(null)

  const fingerprint = useMemo(() => canonicalizeSetupValues(values), [values])

  useEffect(() => {
    if (checkedFingerprintRef.current === null) return
    if (checkedFingerprintRef.current === fingerprint) return
    setStatus('stale')
  }, [fingerprint, status])

  const check = useCallback(async (): Promise<SetupCheckResult | null> => {
    const runId = runIdRef.current + 1
    runIdRef.current = runId

    const checkedFingerprint = canonicalizeSetupValues(values)
    setChecking(true)
    setStatus('checking')
    setError(null)

    try {
      const next = await run({
        mode,
        values,
        ...(keys === undefined ? {} : { keys }),
        ...(useStoredSecrets === undefined ? {} : { useStoredSecrets }),
      })

      if (runId !== runIdRef.current) return next

      checkedFingerprintRef.current = checkedFingerprint
      setResult(next)
      setStatus(next.canSubmit && !hasBlockingIssues(next.issues) ? 'valid' : 'invalid')
      onResult?.(next)
      return next
    } catch (cause) {
      if (runId !== runIdRef.current) return null

      checkedFingerprintRef.current = null
      setResult(null)
      setError(cause)
      setStatus('failed')
      onError?.(cause)
      return null
    } finally {
      if (runId === runIdRef.current) setChecking(false)
    }
  }, [values, run, mode, keys, useStoredSecrets, onResult, onError])

  const invalidate = useCallback(() => {
    runIdRef.current += 1
    checkedFingerprintRef.current = null
    setResult(null)
    setError(null)
    setChecking(false)
    setStatus('idle')
  }, [])

  const issues = result?.issues ?? []
  const canSubmit = status === 'valid' && result?.canSubmit === true && !checking

  return { status, checking, result, error, issues, canSubmit, check, invalidate }
}
