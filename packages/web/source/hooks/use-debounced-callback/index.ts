import { useCallback, useEffect, useMemo, useRef } from 'react'

/** 筛选、搜索等“输入中”操作的统一等待时间 */
export const DEFAULT_DEBOUNCE_MS = 3000

export interface UseDebouncedCallbackResult<Args extends readonly unknown[]> {
  readonly run: (...args: Args) => void
  readonly cancel: () => void
  /** 立即提交最后一次参数；失焦、回车、卸载时使用 */
  readonly flush: () => void
}

/**
 * 带立即提交能力的防抖回调。
 *
 * 输入框必须保留本地草稿，否则 3 秒防抖会让每个字符都等请求完成。
 * 组件卸载时也应 flush，避免用户刚输入完就关闭浮层导致条件丢失。
 */
export function useDebouncedCallback<Args extends readonly unknown[]>(
  callback: (...args: Args) => void,
  delayMs: number = DEFAULT_DEBOUNCE_MS,
): UseDebouncedCallbackResult<Args> {
  const callbackRef = useRef(callback)
  const delayRef = useRef(delayMs)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastArgsRef = useRef<Args | null>(null)

  useEffect(() => { callbackRef.current = callback }, [callback])
  useEffect(() => { delayRef.current = delayMs }, [delayMs])

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    lastArgsRef.current = null
  }, [])

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const args = lastArgsRef.current
    lastArgsRef.current = null
    if (args !== null) callbackRef.current(...args)
  }, [])

  const run = useCallback((...args: Args) => {
    lastArgsRef.current = args
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      const latest = lastArgsRef.current
      lastArgsRef.current = null
      if (latest !== null) callbackRef.current(...latest)
    }, delayRef.current)
  }, [])

  useEffect(() => () => { flush() }, [flush])

  return useMemo(() => ({ run, cancel, flush }), [run, cancel, flush])
}
