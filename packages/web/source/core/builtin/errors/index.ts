import { logger } from '../logger/index.js'
import { toaster } from '../toast/index.js'

import type { WebServiceModule, WebViewOf } from '../../design/unit/define.js'
import type { WebRequestContext } from '../../design/router/guard.js'
import type { WebNavigateOptions, WebRouter } from '../../design/router/define.js'
import type { ReactNode } from 'react'

/**
 * 错误来源（design `product/specs/web-module-kernel.md` 8.5「应用级错误策略」）：
 *
 * - `startup`：模块 `create` / `init` 失败（C9.1），此时路由可能还没建立；
 * - `ready`：首屏后的 `ready` 失败，按降级处理，不砸应用；
 * - `route`：首屏 loader / 守卫抛出的错误（页面上已由节点 `error` 或兜底页接住）；
 * - `async`：运行期未捕获的 Promise 拒绝与全局错误，例如事件回调里没有 catch 的
 *   `await`。
 */
export type WebErrorSource = 'startup' | 'ready' | 'route' | 'async'

/**
 * 错误策略的上下文。
 *
 * 策略只做展示决策：需要跳转时返回 `navigate` 动作，由内核经 router 执行；不直接读
 * `window.location`，也不拼 locale。SSR 侧能读到 `request`，跨页面规则可以按它区分。
 */
export interface WebErrorContext<Services extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  readonly error: unknown
  readonly source: WebErrorSource
  /**
   * 内核 router。
   *
   * 模块 `create` / `init` 失败发生在路由建立之前，这时为 `undefined`；这类来源通常只
   * 需要上报或返回提示。
   */
  readonly router: WebRouter | undefined
  /**
   * 本次装配的 service，按模块名索引，与页面拿到的 `core.services` 一致。
   *
   * 模块启动失败时只包含已经构造完成的那些。
   */
  readonly services: WebViewOf<Services, 'service'>
  /** 仅 SSR / SSG：本次请求的上下文 */
  readonly request?: WebRequestContext
}

/** 策略返回的动作；内核按顺序执行，跳转一律经内核 router */
export type WebErrorAction =
  | {
      /** 跳转；路径与参数语义同 `router.navigate` */
      readonly type: 'navigate'
      readonly path: string
      readonly options?: WebNavigateOptions
    }
  | {
      /** 提示；错误提示只从这里出 */
      readonly type: 'toast'
      readonly message: ReactNode
      /** 默认 `error` */
      readonly level?: 'error' | 'warning' | 'info'
    }
  | {
      /** SSR 宿主使用的 HTTP 状态码；浏览器里忽略，最后一次决定生效 */
      readonly type: 'status'
      readonly status: number
    }

export type WebErrorDecision = WebErrorAction | readonly WebErrorAction[] | void

/**
 * 应用级错误策略：`defineWeb({ onError })` 注册一次。
 *
 * ```ts
 * const app = defineWeb(browserPlatform, {
 *   onError: ({ error, source, router, services }) => {
 *     const status = (error as { status?: number }).status
 *     if (status === 401 && router !== undefined) {
 *       services.account.reset()
 *       return { type: 'navigate', path: '/login' }
 *     }
 *     if (source === 'async') return { type: 'toast', message: '操作失败，请稍后重试' }
 *   },
 * })
 * ```
 */
export type WebErrorPolicy<Services extends readonly WebServiceModule[] = readonly WebServiceModule[]> =
  (context: WebErrorContext<Services>) => WebErrorDecision | Promise<WebErrorDecision>

/** 内核执行动作时需要的外部能力；只给装配器用 */
export interface WebErrorExecution {
  /** `status` 动作的出口；`renderWeb` 用它填返回结果 */
  readonly onStatus?: (status: number) => void
}

/**
 * 调用策略并执行返回的动作。
 *
 * 策略自身抛错只记录日志，不再向上抛：错误处理失败不应替代原错误，也不应打断装配。
 * 没有 router 时 `navigate` 跳过——启动失败早于路由建立，此时没有可跳转的目标。
 */
export async function runErrorPolicy(
  policy: WebErrorPolicy<readonly WebServiceModule[]>,
  context: WebErrorContext<readonly WebServiceModule[]>,
  execution: WebErrorExecution = {},
): Promise<void> {
  let decision: WebErrorDecision
  try {
    decision = await policy(context)
  } catch (error) {
    logger.error('[web] 错误策略执行失败', error)
    return
  }

  const actions = decision === undefined ? [] : Array.isArray(decision) ? decision : [decision]
  for (const action of actions as readonly WebErrorAction[]) {
    // 单个动作失败（例如 navigate 缺必填参数）只记日志：策略在全局错误回调里执行，
    // 这里再抛出会变成新的未捕获拒绝，可能反复进策略。
    try {
      if (action.type === 'navigate') {
        if (context.router === undefined) {
          logger.warn('[web] 错误策略要求跳转，但路由尚未建立', action.path)
          continue
        }
        context.router.navigate(action.path, action.options)
        continue
      }
      if (action.type === 'toast') {
        const level = action.level ?? 'error'
        toaster[level](action.message)
        continue
      }
      execution.onStatus?.(action.status)
    } catch (error) {
      logger.error(`[web] 错误策略的 ${action.type} 动作执行失败`, error)
    }
  }
}
