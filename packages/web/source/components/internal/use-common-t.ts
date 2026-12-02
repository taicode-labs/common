import { useCallback } from 'react'

import { useOptionalI18n } from '../../core/i18n.js'

type Params = Readonly<Record<string, string | number>>

function interpolate(template: string, params?: Params): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}

/**
 * 公共组件读取应用语言包，但不要求调用方传文案。
 *
 * 没有 i18n Provider（测试、独立预览）时使用组件内置中文兜底。
 */
export function useCommonT() {
  const i18n = useOptionalI18n()

  return useCallback(
    (key: string, fallback: string, params?: Params): string => {
      if (i18n === null) return interpolate(fallback, params)
      return i18n.t(key, fallback, params)
    },
    [i18n],
  )
}
