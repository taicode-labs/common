import { useCore, useI18n, useRoutePath, useServiceState, useTheme } from '@taicode/common-web/core'

import type { DemoApp } from './app.js'
import type { Theme } from '@taicode/common-web/core'
import type { ReactElement, ReactNode } from 'react'

/**
 * 根布局：作为一条普通布局路由挂载，页面内容通过 children 交给 common 的路由出口。
 *
 * 布局通过统一 context 消费 router 与 service，不再占用 defineApp 的专用槽位。
 */
export function Shell({ children }: { readonly children?: ReactNode }): ReactElement {
  const { router, services } = useCore<DemoApp>()
  const path = useRoutePath()
  const items = useServiceState(services.todos)
  const pending = items.filter((item) => !item.done).length
  const theme = useTheme()
  const { t, locale, locales, setLocale } = useI18n<DemoApp>()
  const localeLabels: Readonly<Record<string, string>> = {
    'zh-CN': t('shell.locale.zh-CN', '中文'),
    en: t('shell.locale.en', 'English'),
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" />
          <div>
            <strong>module demo</strong>
            <small>{t('shell.pending', '{count} 项未完成 · @taicode/common-web', { count: pending })}</small>
          </div>
        </div>

        <nav>
          {router.routes.map((item) => (
            <a
              key={item.path}
              href={`#${item.path}`}
              className={item.path === path ? 'nav-link active' : 'nav-link'}
            >
              {item.title}
            </a>
          ))}
          {/* 动态路径无法生成无参链接，导航摘要会跳过它，这里手动补一条 */}
          <a
            href="#/reference"
            className={path === '/reference' || path.startsWith('/reference/') ? 'nav-link active' : 'nav-link'}
          >
            {t('shell.nav.reference', '路由参考')}
          </a>
          {/* 实验台同样含参数段，导航摘要里没有它 */}
          <a
            href="#/lab/demo"
            className={path.startsWith('/lab') ? 'nav-link active' : 'nav-link'}
          >
            {t('shell.nav.lab', '内核实验台')}
          </a>
        </nav>

        <div className="shell-prefs">
          <label>
            <span>{t('shell.theme', '主题')}</span>
            <select
              value={theme.theme}
              onChange={(event) => { theme.setTheme(event.target.value as Theme) }}
            >
              <option value="light">{t('shell.theme.light', '浅色')}</option>
              <option value="dark">{t('shell.theme.dark', '深色')}</option>
              <option value="system">{t('shell.theme.system', '跟随系统')}</option>
            </select>
          </label>
          <label>
            <span>{t('shell.locale', '语言')}</span>
            <select value={locale} onChange={(event) => { setLocale(event.target.value) }}>
              {locales.map((code) => (
                <option key={code} value={code}>{localeLabels[code] ?? code}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="sidebar-note">
          {t('shell.note', 'client → service → router → app')}
          <br />
          根应用由 common 内置，卸载时逆序 dispose
        </p>
      </aside>

      <main>{children}</main>
    </div>
  )
}
