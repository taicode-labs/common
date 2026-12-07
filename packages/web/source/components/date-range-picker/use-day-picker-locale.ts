import { enUS, zhCN } from 'react-day-picker/locale'

import { useOptionalI18n } from '../../core/builtin/i18n/index.js'

import type { Locale } from 'react-day-picker'

/** 日历内部的月份、星期与按钮文案跟随应用语言；显式传入的 locale 优先。 */
export function useDayPickerLocale(locale?: Locale): Locale {
  const i18n = useOptionalI18n()
  if (locale !== undefined) return locale
  return i18n?.locale.toLowerCase().startsWith('en') === true ? enUS : zhCN
}
