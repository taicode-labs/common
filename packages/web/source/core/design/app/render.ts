import { routerRuntimeOf, startApp } from './boot/assemble.js'

import type { AnyApp } from './define.js'
import type { Platform } from '../../builtin/platform/index.js'
import type { RequestContext } from '../router/guard.js'
import type { RouteHead } from '../router/route.js'
import type { ReactNode } from 'react'

export interface RenderAppOptions<Env extends object = object> {
  /** 请求的 URL：pathname + search + hash；绝对地址只取这三段，相对地址按站点根解析 */
  readonly url: string | URL
  readonly env: Env
  /** 请求头：透传给守卫与 loader；`cookie` 会解析成 `request.cookies` */
  readonly headers?: Readonly<Record<string, string | undefined>>
  /** 请求取消信号：透传给守卫 / loader，并中止渲染 */
  readonly signal?: AbortSignal
}

export interface RenderAppResult {
  /**
   * 应用 HTML（不含 `<html>` / `<body>`，由宿主套模板）。
   *
   * 内容与浏览器启动后一致：外壳、路由出口、Toaster 都在里面。
   */
  readonly html: string
  /**
   * 当前命中的文档 head（root → leaf 合并）；没有命中页面时省略。
   *
   * 宿主据此拼 `<title>` 与 `<meta>`；内核不会在服务端改任何全局 document。
   */
  readonly head?: RouteHead
  /** 启动与渲染期间被错误边界接管的错误（loader 抛错、渲染错误） */
  readonly startupErrors: readonly unknown[]
  /**
   * 应用级错误策略决定的 HTTP 状态码（`status` 动作）；没有决定时省略，宿主按 200 处理。
   *
   * 跳转与提示由策略在装配 / 渲染期间执行，这里只把状态码交给宿主。
   */
  readonly status?: number
}

/** `react-dom/server` 的最小形状：不同构建导出的渲染器不同，这里只取用得到的 */
interface ServerRenderer {
  readonly renderToReadableStream?: (
    element: ReactNode,
    options?: {
      readonly signal?: AbortSignal
      readonly onError?: (error: unknown) => string | void
    },
  ) => Promise<ReadableStream<Uint8Array> & { readonly allReady: Promise<void> }>
  readonly renderToString?: (
    element: ReactNode,
    options?: { readonly onError?: (error: unknown) => string | void },
  ) => string
}

/**
 * 优先拿支持 Suspense 的 Web Streams 渲染器。
 *
 * Node 下 `react-dom/server` 解析到 node 构建，只有 `renderToPipeableStream`；等价的
 * Web Streams 构建在 `react-dom/server.browser`，Node 18+ 自带 `ReadableStream`，因此
 * 服务端与 edge runtime 走同一条路径，也无需依赖 `node:stream`。
 *
 * 两个构建都没有时（极老的 React）退回 `renderToString`：能出首屏，但 Suspense 边界
 * 只输出 fallback。
 */
async function loadServerRenderer(): Promise<ServerRenderer> {
  const server = await import('react-dom/server') as ServerRenderer
  if (typeof server.renderToReadableStream === 'function') return server

  // 非字面量 specifier：这个子路径没有类型声明，且只在 node 构建下需要
  const browserSpecifier = 'react-dom/server.browser'
  const browser = await import(browserSpecifier).catch(() => undefined) as ServerRenderer | undefined
  if (browser !== undefined && typeof browser.renderToReadableStream === 'function') return browser

  return server
}

async function renderToHtml(element: ReactNode, signal: AbortSignal, errors: unknown[]): Promise<string> {
  const renderer = await loadServerRenderer()
  const onError = (error: unknown): void => { errors.push(error) }

  if (renderer.renderToReadableStream !== undefined) {
    const stream = await renderer.renderToReadableStream(element, { signal, onError })
    // 等全部 Suspense 边界就绪，产出完整 HTML；hydrateRoot 会按同一棵树接管
    await stream.allReady
    return new Response(stream).text()
  }

  if (renderer.renderToString !== undefined) {
    return renderer.renderToString(element, { onError })
  }

  throw new Error('[web] renderApp 需要 react-dom/server：当前环境没有可用的渲染函数')
}

/** 只取 pathname / search / hash；相对地址按站点根解析 */
function normalizeUrl(input: string | URL): URL {
  if (input instanceof URL) return input
  return new URL(input.startsWith('/') ? input : `/${input}`, 'http://localhost')
}

/** `cookie` 头 → 守卫 / loader 读的键值对；畸形片段跳过，不让请求直接失败 */
function parseCookies(header: string | undefined): Readonly<Record<string, string | undefined>> {
  const cookies: Record<string, string | undefined> = {}
  if (header === undefined) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const name = part.slice(0, index).trim()
    if (name === '') continue
    const value = part.slice(index + 1).trim()
    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = value
    }
  }
  return cookies
}

function headerOf(headers: Readonly<Record<string, string | undefined>> | undefined, name: string): string | undefined {
  if (headers === undefined) return undefined
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return value
  }
  return undefined
}

/**
 * 服务端渲染一个 URL：装配 → 首次加载（loader / 守卫）→ 渲染 HTML → 释放模块。
 *
 * SSR 与 SSG 共用这一条路径：SSR 每个请求调用一次，SSG 枚举静态路径逐个调用。
 * 每次调用都是新的一份模块图，互不影响；返回后模块已经释放，不会留下连接或订阅。
 *
 * ```ts
 * const { html, head } = await renderApp(app, browserPlatform, {
 *   url: request.url,
 *   env: { apiBase: process.env.API_BASE },
 *   headers: request.headers,
 * })
 * ```
 *
 * 首屏 loader 的数据已经在 HTML 里；客户端 hydration 复用同一份路由树，但 `service`
 * 里的运行期状态需要在客户端重新建立（dehydrated 快照属后续能力）。
 */
export async function renderApp<Env extends object = object>(app: AnyApp<Env>, platform: Platform, options: RenderAppOptions<Env>): Promise<RenderAppResult> {
  if (app == null || app.definition == null) {
    throw new Error('[web] renderApp 需要 defineApp 的产物')
  }
  if (platform == null) {
    throw new Error('[web] renderApp 需要宿主平台')
  }

  const url = normalizeUrl(options.url)
  const signal = options.signal ?? new AbortController().signal
  const request: RequestContext = {
    url,
    headers: options.headers ?? {},
    cookies: parseCookies(headerOf(options.headers, 'cookie')),
    signal,
  }

  const handle = await startApp(app, platform, {
    env: options.env,
    url: `${url.pathname}${url.search}${url.hash}`,
    request,
  })

  try {
    if (handle.root === undefined) {
      throw new Error('[web] renderApp 需要 routes：在 defineApp 里声明至少一条路由')
    }

    const head = routerRuntimeOf(handle)?.head()
    const renderErrors: unknown[] = []
    const html = await renderToHtml(handle.root, signal, renderErrors)

    // 同一次首屏里，loader 错误既会进 handle.startupErrors，也会被 React 的 onError
    // 再报一次；按引用去重，宿主只需要上报一次。
    const seen = new Set<unknown>(handle.startupErrors)
    const startupErrors = [...handle.startupErrors]
    for (const error of renderErrors) {
      if (seen.has(error)) continue
      seen.add(error)
      startupErrors.push(error)
    }

    return {
      html,
      ...(head === undefined ? {} : { head }),
      startupErrors: Object.freeze(startupErrors),
      ...(handle.errorStatus === undefined ? {} : { status: handle.errorStatus }),
    }
  } finally {
    await handle.dispose()
  }
}
