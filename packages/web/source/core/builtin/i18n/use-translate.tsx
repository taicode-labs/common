import { useCallback } from 'react'

import { useOptionalI18n } from './index.js'

export type TranslatorParams = Readonly<Record<string, string | number>>

/** locale → key → 文案；组件把自己的语言包整体传进来 */
export type TranslatorMessages<Key extends string = string> = Readonly<
  Record<string, Readonly<Record<Key, string>>>
>

export type Translator<Key extends string = string> = (
  key: Key,
  params?: TranslatorParams,
) => string

function interpolate(template: string, params?: TranslatorParams): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}

/**
 * 组件自带语言包的翻译器。
 *
 * 每个组件把自己的文案按语言写成一个对象传进来：
 *
 * ```ts
 * const messages = {
 *   'zh-CN': { confirm: '确认', cancel: '取消' },
 *   'en-US': { confirm: 'Confirm', cancel: 'Cancel' },
 * }
 * const t = useTranslate(messages)
 * t('confirm') // 跟随应用当前语言
 * ```
 *
 * `useTranslate` 只向全局 i18n 借「当前语言」，不要求应用把组件词条合并进全局
 * 语言包。缺少当前语言时退回 `defaultLocale`，再退回语言表里的第一项，最后退回 key。
 */
export function useTranslate<Messages extends TranslatorMessages>(
  messages: Messages,
  defaultLocale = 'zh-CN',
): Translator<Extract<keyof Messages[keyof Messages], string>> {
  const i18n = useOptionalI18n()
  const locale = i18n?.locale ?? defaultLocale

  return useCallback(
    (key, params) => {
      const table = messages[locale]
        ?? messages[defaultLocale]
        ?? (Object.values(messages)[0] as Readonly<Record<string, string>> | undefined)
      return interpolate(table?.[key] ?? String(key), params)
    },
    [defaultLocale, locale, messages],
  )
}
