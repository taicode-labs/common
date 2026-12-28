import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { applyDocumentLang } from '../platform/host.js'
import { browserPlatform } from '../platform/index.js'

import type { AnyWebApp, WebAppI18nKeys } from '../../design/app/define.js'
import type { Platform } from '../platform/index.js'
import type { ReactElement, ReactNode } from 'react'

/** 一个语言包：扁平 key → 文案；`{name}` 由 `t(key, fallback, params)` 替换 */
export type WebLocaleMessages = Readonly<Record<string, string>>

/** 语言包本身，或按需加载它的 loader；loader 用于把非默认语言拆成独立 chunk */
export type WebLocaleLoader = WebLocaleMessages | (() => WebLocaleMessages | Promise<WebLocaleMessages>)

declare const WEB_I18N_KEYS: unique symbol

/**
 * i18n 配置：由 `defineWeb` 的 `ui.i18n` 槽位传入。
 *
 * 默认语言的文案不在语言包里，由 `t(key, fallback)` 的兜底参数提供；其余语言按
 * `locales` 里的 loader 按需加载。`defineI18n<typeof en>(…)` 用英文语言包的类型带出
 * `t` 的 key 联合，语言包本身只作为 type 引入，不会打进首屏。
 */
export interface WebI18nConfig<Key extends string = string> {
  readonly defaultLocale: string
  /** 非默认语言的语言包；缺 key 时继续用 `t` 的兜底文案 */
  readonly locales?: Readonly<Record<string, WebLocaleLoader>>
  /** 当前语言缺词条时先查这里的语言包；仍缺则用兜底文案 */
  readonly fallbackLocale?: string
  /** 存储键（`platform.storage.local`）；传 false 不持久化 */
  readonly storageKey?: string | false
  /** 仅类型载体：`defineI18n<typeof en>` 从这里带出词条 key */
  readonly [WEB_I18N_KEYS]?: Key
}

/** 从配置里取 key 联合；没有标注时为 string */
export type WebI18nKeys<Config> = Config extends WebI18nConfig<infer Key> ? Key : string

/**
 * 声明语言包加载器并固定 `t` 的 key 类型。
 *
 * ```ts
 * import type english from './locales/en.json'
 *
 * export const i18n = defineI18n<typeof english>({
 *   defaultLocale: 'zh-CN',
 *   locales: { en: () => import('./locales/en.json').then((module) => module.default) },
 * })
 * ```
 */
export function defineI18n<Messages extends WebLocaleMessages>(
  config: WebI18nConfig<Extract<keyof Messages, string>>,
): WebI18nConfig<Extract<keyof Messages, string>> {
  return config
}

export interface WebI18nState<Key extends string = string> {
  readonly locale: string
  /** 可选语言：默认语言在首位，其余来自 `locales` 的键 */
  readonly locales: readonly string[]
  setLocale(locale: string): void
  /**
   * 按 key 取当前语言的文案；缺词条时依次回退 `fallbackLocale`、`fallback`。
   *
   * `fallback` 是代码里的中文原文，因此默认语言不需要语言包，加载失败也照常可读。
   */
  t(key: Key, fallback: string, params?: Readonly<Record<string, string | number>>): string
}

const DEFAULT_STORAGE_KEY = 'web-locale'
const NO_LOCALES: Readonly<Record<string, WebLocaleLoader>> = {}
const I18nContext = createContext<WebI18nState | null>(null)

function formatMessage(template: string, params?: Readonly<Record<string, string | number>>): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}

function readStored(platform: Platform, storageKey: string | false): string | undefined {
  if (storageKey === false) return undefined
  return platform.storage.local.get(storageKey) ?? undefined
}

/** 内核自动挂载的 i18n Provider；应用不需要自己包 */
export function WebI18nProvider<Key extends string = string>(
  props: {
    readonly config?: WebI18nConfig<Key>
    readonly platform?: Platform
    /** 语言变化时通知非 React 运行时（错误目录、上报等）。 */
    readonly onLocaleChange?: (locale: string) => void
    readonly children: ReactNode
  },
): ReactElement {
  const { config, children, onLocaleChange } = props
  const platform = props.platform ?? browserPlatform
  const storageKey = config?.storageKey ?? DEFAULT_STORAGE_KEY
  const defaultLocale = config?.defaultLocale ?? 'zh-CN'
  const fallbackLocale = config?.fallbackLocale
  const sources = config?.locales ?? NO_LOCALES
  const languages = useMemo(() => {
    const declared = Object.keys(sources)
    return declared.includes(defaultLocale) ? declared : [defaultLocale, ...declared]
  }, [defaultLocale, sources])
  const [messages, setMessages] = useState<Readonly<Record<string, WebLocaleMessages>>>({})
  const loads = useRef(new Map<string, Promise<WebLocaleMessages>>())
  const [locale, setLocaleState] = useState<string>(() => {
    const stored = readStored(platform, storageKey)
    if (stored === undefined) return defaultLocale
    return languages.includes(stored) ? stored : defaultLocale
  })

  useEffect(() => {
    applyDocumentLang(locale)
    onLocaleChange?.(locale)
  }, [locale, onLocaleChange])

  const load = useCallback((code: string): Promise<WebLocaleMessages> | undefined => {
    const source = sources[code]
    if (source === undefined) return undefined
    if (typeof source !== 'function') return Promise.resolve(source)
    const running = loads.current.get(code)
    if (running !== undefined) return running
    const task = Promise.resolve()
      .then(() => source())
      .catch((error: unknown) => {
        // 失败后允许切走再切回时重试；当前语言先用兜底文案
        loads.current.delete(code)
        throw error
      })
    loads.current.set(code, task)
    return task
  }, [sources])

  useEffect(() => {
    let alive = true
    void (async () => {
      const targets = new Set([locale, fallbackLocale].filter((code): code is string => code !== undefined))
      const entries = await Promise.all([...targets].map(async (code) => {
        const task = load(code)
        if (task === undefined) return undefined
        try {
          return { code, messages: await task }
        } catch {
          return undefined
        }
      }))
      if (!alive) return
      const loaded = entries.filter((entry): entry is { readonly code: string; readonly messages: WebLocaleMessages } => entry !== undefined)
      if (loaded.length === 0) return
      setMessages((previous) => {
        const next = { ...previous }
        let changed = false
        for (const entry of loaded) {
          if (next[entry.code] !== entry.messages) {
            next[entry.code] = entry.messages
            changed = true
          }
        }
        return changed ? next : previous
      })
    })()
    return () => { alive = false }
  }, [fallbackLocale, load, locale])

  const setLocale = useCallback((next: string): void => {
    if (!languages.includes(next)) return
    setLocaleState(next)
    if (storageKey === false) return
    platform.storage.local.set(storageKey, next)
  }, [languages, platform, storageKey])

  const t = useCallback((key: Key, fallback: string, params?: Readonly<Record<string, string | number>>): string => {
    const current = messages[locale]
    const backup = fallbackLocale === undefined ? undefined : messages[fallbackLocale]
    return formatMessage(current?.[key] ?? backup?.[key] ?? fallback, params)
  }, [fallbackLocale, locale, messages])

  const value = useMemo<WebI18nState<Key>>(
    () => ({ locale, locales: languages, setLocale, t }),
    [languages, locale, setLocale, t],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/**
 * 读取当前语言与 `t`；Provider 由内核自动挂载。
 *
 * 传入应用类型（`useI18n<DemoApp>()`）时，`t` 的 key 由英文语言包推断；
 * 不传时为 string，key 不做检查。
 */
export function useI18n<App extends AnyWebApp = AnyWebApp>(): WebI18nState<WebAppI18nKeys<App>> {
  const state = useContext(I18nContext)
  if (state === null) {
    throw new Error('[web] useI18n 只能在 web 应用内使用')
  }
  return state as WebI18nState<WebAppI18nKeys<App>>
}

/**
 * 可选读取当前 i18n。
 *
 * 公共组件在应用内应使用应用语言包，但在单元测试、设计页或独立预览里可能没有
 * Provider；此时返回 `null`，组件回退到内置中文文案，而不是直接抛错。
 */
export function useOptionalI18n<App extends AnyWebApp = AnyWebApp>(): WebI18nState<WebAppI18nKeys<App>> | null {
  return useContext(I18nContext) as WebI18nState<WebAppI18nKeys<App>> | null
}
