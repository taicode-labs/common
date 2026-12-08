import type { WebAccess } from '../../../builtin/auth/index.js'

/** 路由访问被拒绝的两种原因：未登录 vs 已登录但缺少权限 */
export type WebAccessDeniedKind = 'unauthenticated' | 'denied'

/**
 * 守卫在「没有配置业务去向」时抛出的哨兵错误。
 *
 * 抛出而不是直接放行，是为了让引擎中断 `beforeLoad`，被拦截页面的 loader 不会执行；
 * 错误交给最近的错误边界，由内核渲染内置说明页（而不是让业务页误渲染）。
 */
export class WebAccessDeniedError extends Error {
  readonly kind: WebAccessDeniedKind
  readonly access: WebAccess | undefined

  constructor(kind: WebAccessDeniedKind, access?: WebAccess) {
    super(kind === 'unauthenticated' ? '[web] 需要登录后才能访问' : '[web] 没有访问该页面的权限')
    this.name = 'WebAccessDeniedError'
    this.kind = kind
    this.access = access
  }
}

export function isWebAccessDeniedError(error: unknown): error is WebAccessDeniedError {
  return error instanceof WebAccessDeniedError
}
