import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { SystemConfigRecord } from './types.js'

export interface UseSystemConfigCatalogOptions<TConfig extends SystemConfigRecord> {
  /** 拉取整份配置目录；失败时抛错，首载失败由 hook 落到 `error`。 */
  readonly load: () => Promise<readonly TConfig[]>
  /** 是否在挂载时自动加载，默认 true。 */
  readonly autoLoad?: boolean
  /** 刷新失败时是否清空旧数据；默认保留最近一次成功结果。 */
  readonly clearOnError?: boolean
}

export interface UseSystemConfigCatalogResult<TConfig extends SystemConfigRecord> {
  readonly configs: readonly TConfig[]
  readonly byKey: ReadonlyMap<string, TConfig>
  readonly loading: boolean
  readonly loaded: boolean
  readonly error: unknown | null
  /** 刷新失败会先写入 `error` 再抛错，方便页面另外 toast。 */
  readonly refresh: () => Promise<void>
}

/**
 * 系统配置页的目录读取状态机。
 *
 * 只处理“加载 / 刷新 / 错误 / 按 key 索引”，不碰配置字段和提交载荷。
 * 并发刷新只认最后一次，旧请求晚返回时不会覆盖新结果。
 */
export function useSystemConfigCatalog<TConfig extends SystemConfigRecord>(
  options: UseSystemConfigCatalogOptions<TConfig>,
): UseSystemConfigCatalogResult<TConfig> {
  const { autoLoad = true, clearOnError = false } = options
  const loadRef = useRef(options.load)
  const requestIdRef = useRef(0)
  const [configs, setConfigs] = useState<readonly TConfig[]>([])
  const [loading, setLoading] = useState(autoLoad)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<unknown | null>(null)

  useEffect(() => {
    loadRef.current = options.load
  }, [options.load])

  const refresh = useCallback(async (): Promise<void> => {
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setLoading(true)
    setError(null)

    try {
      const next = await loadRef.current()
      if (requestId !== requestIdRef.current) return
      setConfigs(next)
      setLoaded(true)
      setError(null)
    } catch (cause) {
      if (requestId !== requestIdRef.current) return
      if (clearOnError) setConfigs([])
      setError(cause)
      throw cause
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [clearOnError])

  useEffect(() => {
    if (!autoLoad) return
    void refresh().catch(() => {})
  }, [autoLoad, refresh])

  const byKey = useMemo(
    () => new Map(configs.map(config => [config.key, config] as const)),
    [configs],
  )

  return {
    configs,
    byKey,
    loading,
    loaded,
    error,
    refresh,
  }
}
