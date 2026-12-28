import { SystemError, UserError } from '@taicode/common-base'

import { logger } from '../logger/index.js'
import { toaster } from '../toast/index.js'
import { isHttpError } from '../../../utils/http-error/index.js'

import type { WebNavigateOptions, WebRouter } from '../../design/router/define.js'

/** 错误来源。 */
export type ErrorSource = 'startup' | 'ready' | 'route' | 'action' | 'async'

/**
 * 错误的默认消费方式。
 *
 * - `global`：未接管时由框架 toast；
 * - `inline`：留给表单 / 局部区域展示，不自动 toast；
 * - `route`：由路由错误槽展示；
 * - `silent`：只执行 policy，不自动展示。
 */
export type ErrorPresentation = 'global' | 'inline' | 'route' | 'silent'

/** 目录按错误类别兜底时使用的分类，不是新的错误对象。 */
export type ErrorKind = 'user' | 'system' | 'http' | 'network' | 'unknown'

const handledErrors = new WeakSet<object>()

/** 标记已经被路由 / 渲染边界接管的原始异常，避免再次进入全局未捕获错误链路。 */
export function markErrorHandled(error: unknown): void {
  if (isRecord(error)) handledErrors.add(error)
}

export function isErrorHandled(error: unknown): boolean {
  return isRecord(error) && handledErrors.has(error)
}

export type ErrorMessageSet = Readonly<Record<string, string>>

export interface ErrorDescriptor {
  /** locale → 文案；优先当前与回退 locale，其次同语言前缀，最后取已声明的任一文案。 */
  readonly messages: ErrorMessageSet
}

export interface ErrorCatalog<Code extends string = string> {
  /** 所有未登记错误码的兜底文案。 */
  readonly default?: ErrorMessageSet
  /**
   * 按错误类别提供的文案，用于没有业务错误码的 network / system / unknown 等错误。
   *
   * 错误码目录优先于这里；目录项明确为 `null` 时直接保留服务端文案。
   */
  readonly kinds?: Partial<Record<ErrorKind, ErrorMessageSet>>
  /**
   * 已知错误码的本地化目录。
   *
   * `null` 表示明确保留服务端文案；没有配置则回退到服务端文案和 default。
   */
  readonly codes: Readonly<Record<Code, ErrorDescriptor | null>>
}

/**
 * 声明错误目录。
 *
 * 目录会被同步打包，避免语言 chunk 尚未加载时错误处理自身无法展示文案。
 */
export function defineErrorCatalog<Code extends string>(
  catalog: ErrorCatalog<Code>,
): ErrorCatalog<Code> {
  return catalog
}

interface ErrorFacts {
  readonly kind: ErrorKind
  readonly code?: string
  readonly rawMessage?: string
  readonly cancelled?: boolean
}

const NETWORK_MESSAGE_PATTERN = /^(Failed to fetch|Load failed|NetworkError\b|Network request failed)/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function stringValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text === '' ? undefined : text
}

function isAbortError(error: unknown): boolean {
  return isRecord(error) && (error.name === 'AbortError' || error.code === 'ABORT_ERR')
}

function isNetworkError(error: unknown): boolean {
  if (!isRecord(error) || typeof error.message !== 'string') return false
  return NETWORK_MESSAGE_PATTERN.test(error.message.trim())
}

/**
 * 只提取格式化所需事实，不创建新的公开错误对象。
 *
 * policy、action 和 `ErrorDetails` 始终持有并透传原始异常。
 */
function inspectError(error: unknown, seen: WeakSet<object> = new WeakSet<object>()): ErrorFacts {
  if (isAbortError(error)) {
    const rawMessage = stringValue((error as { message?: unknown }).message)
    return {
      kind: 'unknown',
      cancelled: true,
      ...(rawMessage === undefined ? {} : { rawMessage }),
    }
  }

  if (UserError.is(error)) {
    const code = stringValue(error.type)
    const rawMessage = stringValue(error.message)
    return {
      kind: 'user',
      ...(code === undefined ? {} : { code }),
      ...(rawMessage === undefined ? {} : { rawMessage }),
    }
  }

  if (SystemError.is(error)) {
    const code = stringValue(error.type)
    const rawMessage = stringValue(error.message)
    return {
      kind: 'system',
      ...(code === undefined ? {} : { code }),
      ...(rawMessage === undefined ? {} : { rawMessage }),
    }
  }

  if (isHttpError(error)) {
    const code = stringValue(error.code)
    const rawMessage = stringValue(error.message)
    return {
      kind: 'http',
      ...(code === undefined ? {} : { code }),
      ...(rawMessage === undefined ? {} : { rawMessage }),
    }
  }

  if (isRecord(error)) {
    if (seen.has(error)) return { kind: 'unknown' }
    seen.add(error)

    // 一些生成式 SDK 用 `{ error: { status, message } }` 包装 HTTP 错误。
    if (isRecord(error.error)) return inspectError(error.error, seen)
  }

  if (isNetworkError(error)) {
    const rawMessage = stringValue((error as { message?: unknown }).message)
    return {
      kind: 'network',
      ...(rawMessage === undefined ? {} : { rawMessage }),
    }
  }

  const code = isRecord(error) ? stringValue(error.code) : undefined
  const rawMessage = isRecord(error)
    ? stringValue(error.message)
    : typeof error === 'string'
      ? stringValue(error)
      : error instanceof Error
        ? stringValue(error.message)
        : undefined

  return {
    kind: 'unknown',
    ...(code === undefined ? {} : { code }),
    ...(rawMessage === undefined ? {} : { rawMessage }),
  }
}

/** 判断原始异常是否表示请求被取消。 */
export function isCancelledError(error: unknown): boolean {
  return inspectError(error).cancelled === true
}

function localeCandidates(locale: string | undefined, fallbackLocale: string | undefined, defaultLocale: string): readonly string[] {
  const candidates: string[] = []
  for (const value of [locale, fallbackLocale, defaultLocale]) {
    if (value !== undefined && !candidates.includes(value)) candidates.push(value)
  }
  for (const value of [...candidates]) {
    const language = value.split('-')[0]
    if (language !== undefined && !candidates.includes(language)) candidates.push(language)
  }
  return candidates
}

function pickMessage(messages: ErrorMessageSet | undefined, locales: readonly string[]): string | undefined {
  if (messages === undefined) return undefined
  for (const locale of locales) {
    const message = stringValue(messages[locale])
    if (message !== undefined) return message
  }
  for (const locale of locales) {
    const language = locale.split('-')[0]
    if (language === undefined) continue
    for (const [key, value] of Object.entries(messages)) {
      if (key.split('-')[0] === language && stringValue(value) !== undefined) return value
    }
  }
  return Object.values(messages).map(stringValue).find((value): value is string => value !== undefined)
}

function defaultText(locale: string): string {
  return locale.toLowerCase().startsWith('en')
    ? 'The request failed. Please try again.'
    : '请求失败，请稍后重试'
}

/**
 * 把 common 原始错误格式化为当前语言文案。
 *
 * 识别 `UserError` / `SystemError` / `HttpError`、SDK 包装错误、网络错误与普通异常；
 * 返回值只用于展示，不替代原始异常。
 */
export function formatError(error: unknown, catalog: ErrorCatalog<never> | undefined, locale: string | undefined, fallbackLocale?: string, defaultLocale = 'zh-CN'): string {
  const facts = inspectError(error)
  const locales = localeCandidates(locale, fallbackLocale, defaultLocale)
  const codes = catalog?.codes as Readonly<Record<string, ErrorDescriptor | null>> | undefined
  const descriptor = facts.code === undefined ? undefined : codes?.[facts.code]

  if (descriptor === null) {
    return facts.rawMessage
      ?? pickMessage(catalog?.default, locales)
      ?? defaultText(locales[0] ?? defaultLocale)
  }

  const catalogMessage = pickMessage(descriptor?.messages, locales)
  if (catalogMessage !== undefined) return catalogMessage

  const kindMessage = pickMessage(catalog?.kinds?.[facts.kind], locales)
  if (kindMessage !== undefined) return kindMessage

  if (facts.rawMessage !== undefined && facts.rawMessage !== facts.code) return facts.rawMessage

  return pickMessage(catalog?.default, locales)
    ?? defaultText(locales[0] ?? defaultLocale)
}

/**
 * 错误策略上下文。
 *
 * 策略只有一个职责：针对少量跨页面例外声明消费决定。`error` 是业务抛出的原始异常，
 * `source` 标明它来自哪个生命周期；格式化、路由、服务和请求上下文都由内核独占。
 */
export interface ErrorPolicyContext {
  readonly error: unknown
  readonly source: ErrorSource
}

/**
 * 策略返回的单个同步决定。
 *
 * 返回 `void` 时继续走内核默认消费；其余决定由内核解释和执行。
 */
export type ErrorDecision =
  | void
  | {
      readonly type: 'navigate'
      readonly path: string
      readonly options?: WebNavigateOptions
    }
  | {
      readonly type: 'toast'
      readonly level?: 'error' | 'warning' | 'info'
    }
  | {
      readonly type: 'silent'
    }
  | {
      readonly type: 'status'
      readonly status: number
    }

export type ErrorPolicy = (context: ErrorPolicyContext) => ErrorDecision

export interface WebAppErrorOptions {
  readonly catalog?: ErrorCatalog<never>
  /**
   * 应用只声明跨页面例外规则，并同步返回单个决定；返回 `void` 时由框架执行默认消费策略。
   */
  readonly policy?: ErrorPolicy
}

/** 内核执行决定时需要的能力；不暴露给策略。 */
interface ErrorExecution {
  readonly router?: WebRouter
  readonly message: string
  readonly onStatus?: (status: number) => void
}

export interface ErrorRuntimeReport {
  readonly source: ErrorSource
  readonly presentation?: ErrorPresentation
  readonly router?: WebRouter
}

export interface ErrorRuntime {
  format(error: unknown, locale?: string): string
  report(error: unknown, report: ErrorRuntimeReport): void
  setLocale(locale: string): void
  getLocale(): string
}

export interface CreateErrorRuntimeOptions {
  readonly catalog?: ErrorCatalog<never>
  readonly policy?: ErrorPolicy
  readonly defaultLocale?: string
  readonly fallbackLocale?: string
  readonly getRouter?: () => WebRouter | undefined
  readonly onStatus?: (status: number) => void
}

export function createErrorRuntime(
  options: CreateErrorRuntimeOptions = {},
): ErrorRuntime {
  let locale = options.defaultLocale ?? 'zh-CN'
  const format = (error: unknown, targetLocale = locale): string => (
    formatError(
      error,
      options.catalog,
      targetLocale,
      options.fallbackLocale,
      options.defaultLocale,
    )
  )

  return {
    format,
    setLocale(next) {
      if (next.trim() !== '') locale = next
    },
    getLocale() {
      return locale
    },
    report(error, report) {
      if (isCancelledError(error)) return

      const facts = inspectError(error)
      if (facts.kind === 'system' || facts.kind === 'unknown') {
        logger.error(`[web] ${report.source} 错误`, error)
      }

      const presentation = report.presentation ?? 'global'
      const router = report.router ?? options.getRouter?.()
      const message = format(error)

      let handled = false
      if (options.policy !== undefined) {
        handled = runErrorPolicy(
          options.policy,
          {
            error,
            source: report.source,
          },
          {
            ...(router === undefined ? {} : { router }),
            message,
            ...(options.onStatus === undefined ? {} : { onStatus: options.onStatus }),
          },
        )
      }

      if (!handled && presentation === 'global') {
        toaster.error(message)
      }
    },
  }
}

/**
 * 调用策略并执行返回的动作。
 *
 * 返回值表示策略是否明确接管了这次错误；`void` 表示继续走框架默认策略。
 * 策略自身抛错只记录日志，不再向上抛。
 */
function runErrorPolicy(policy: ErrorPolicy, context: ErrorPolicyContext, execution: ErrorExecution): boolean {
  let decision: ErrorDecision
  try {
    decision = policy(context)
  } catch (error) {
    logger.error('[web] 错误策略执行失败', error)
    return false
  }

  if (decision === undefined) return false
  if (typeof decision !== 'object' || decision === null || typeof decision.type !== 'string') {
    logger.error('[web] 错误策略必须返回单个决定', decision)
    return false
  }

  try {
    if (decision.type === 'navigate') {
      if (execution.router === undefined) {
        logger.warn('[web] 错误策略要求跳转，但路由尚未建立', decision.path)
      } else {
        execution.router.navigate(decision.path, decision.options)
      }
      return true
    }
    if (decision.type === 'toast') {
      const level = decision.level ?? 'error'
      toaster[level](execution.message)
      return true
    }
    if (decision.type === 'silent') {
      return true
    }
    if (decision.type === 'status') {
      if (!Number.isInteger(decision.status) || decision.status < 100 || decision.status > 599) {
        logger.error('[web] 错误策略返回了非法状态码', decision.status)
      } else {
        execution.onStatus?.(decision.status)
      }
      return true
    }
    logger.error('[web] 错误策略返回了未知决定', decision)
    return false
  } catch (error) {
    logger.error(`[web] 错误策略的 ${decision.type} 决定执行失败`, error)
    return true
  }
}
