import { forwardRef, useCallback } from 'react'

import { useCore } from './context.js'

import type { WebAppRoute, WebRouteTarget } from '../route.js'
import type { AnchorHTMLAttributes, ForwardedRef, MouseEvent, ReactElement, RefAttributes } from 'react'

/**
 * 导航目标的运行时形状：泛型在类型层把 `to` / `params` / `search` 绑到路由声明上，
 * 组件内部按同一份运行时结构读取。
 */
interface NavigationTarget {
  readonly to: string
  readonly params?: Readonly<Record<string, string | number | undefined>>
  readonly search?: unknown
  readonly hash?: string
  readonly replace?: boolean
}

function targetOf<Target extends NavigationTarget>(target: Target): NavigationTarget {
  const { to, params, search, hash, replace } = target
  return { to, params, search, hash, replace }
}

/** `useNavigate()` 的返回值：参数按传入的路由表推导 */
export type WebNavigate<Routes extends readonly WebAppRoute[]> = (target: WebRouteTarget<Routes>) => void

/**
 * 命令式导航：和 `router.navigate` 相同，但 `to` / `params` / `search` 由路由表约束。
 *
 * ```tsx
 * const navigate = useNavigate<typeof routes>()
 * navigate({ to: '/manage/events', search: { page: 2 } })
 * ```
 */
export function useNavigate<Routes extends readonly WebAppRoute[] = readonly WebAppRoute[]>(): WebNavigate<Routes> {
  const { router } = useCore()

  return useCallback((target: WebRouteTarget<Routes>) => {
    const { to, params, search, hash, replace } = targetOf(target as unknown as NavigationTarget)
    router.navigate(to, { params, search, hash, replace: replace === true })
  }, [router])
}

/** `Link` 的 props：除 `href` 外的锚点属性 + 路由目标 */
export type WebLinkProps<Routes extends readonly WebAppRoute[]> =
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & WebRouteTarget<Routes>

/**
 * 路由链接：`href` 由 `router.href` 生成，普通左键点击交给内核导航。
 *
 * 修饰键、中键、`target` 非 `_self` 时不拦截，保留浏览器的新标签页 / 下载等默认行为。
 *
 * ```tsx
 * <Link to="/manage/events/detail" search={{ eventId: event.id }}>查看</Link>
 * ```
 */
function LinkView<Routes extends readonly WebAppRoute[] = readonly WebAppRoute[]>(
  props: WebLinkProps<Routes>,
  ref: ForwardedRef<HTMLAnchorElement>,
): ReactElement {
  const {
    to,
    params,
    search,
    hash,
    replace,
    onClick,
    target,
    children,
    ...rest
  } = props as unknown as NavigationTarget & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { children?: ReactElement | string | number | null }
  const { router } = useCore()
  const href = router.href(to, { params, search, hash })

  const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    onClick?.(event)
    if (event.defaultPrevented) return
    if (event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (target !== undefined && target !== '_self') return

    event.preventDefault()
    router.navigate(to, { params, search, hash, replace: replace === true })
  }

  return <a {...rest} ref={ref} href={href} target={target} onClick={handleClick}>{children}</a>
}

export const Link = forwardRef(LinkView) as <Routes extends readonly WebAppRoute[] = readonly WebAppRoute[]>(
  props: WebLinkProps<Routes> & RefAttributes<HTMLAnchorElement>,
) => ReactElement
