import { useCallback, useEffect, useRef, useState } from 'react'

const DEFAULT_RESET_MS = 1600

export interface UseCopyToClipboardResult {
  readonly copied: boolean
  readonly copy: (value: string) => Promise<boolean>
}

/** 剪贴板写入与短暂成功态的公共实现，避免各复制入口重复管理定时器。 */
export function useCopyToClipboard(resetMs = DEFAULT_RESET_MS): UseCopyToClipboardResult {
  const [copied, setCopied] = useState(false)
  const resetTimerRef = useRef<number | undefined>(undefined)

  const clearResetTimer = useCallback(() => {
    if (resetTimerRef.current !== undefined) {
      window.clearTimeout(resetTimerRef.current)
      resetTimerRef.current = undefined
    }
  }, [])

  useEffect(() => clearResetTimer, [clearResetTimer])

  const copy = useCallback(async (value: string) => {
    clearResetTimer()
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = undefined
        setCopied(false)
      }, resetMs)
      return true
    } catch {
      setCopied(false)
      return false
    }
  }, [clearResetTimer, resetMs])

  return { copied, copy }
}
