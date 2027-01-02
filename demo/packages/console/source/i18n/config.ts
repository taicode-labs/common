import type { I18nConfig } from '@taicode/common-web/core'

export const i18n = {
  defaultLocale: 'zh-CN',
  locales: {
    en: () => import('../locales/en.json').then((module) => module.default),
  },
} satisfies I18nConfig
