import { forwardRef } from 'react'
import type { AnchorHTMLAttributes, ComponentType, MouseEvent, ReactNode } from 'react'

import { useOptionalCore } from '../../core/design/router/runtime/context.js'

/**
 * 所有导航类公共组件共用的链接契约。
 *
 * 自定义实现必须转发 ref，并把收到的其余属性原样透传。侧栏、下拉菜单都依赖
 * Slot 注入 `aria-*`、事件处理器与 ref；丢掉它们会让高亮、键盘焦点或 roving
 * focus 失效。
 */
export interface NavigationLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** 目标路径；不含 locale 前缀时由调用方的链接组件负责补全 */
  to: string
  /** 结构化查询参数；默认实现会将其拼进 href */
  search?: Record<string, unknown>
  children: ReactNode
}

export type NavigationLinkComponent = ComponentType<NavigationLinkProps>

function hrefWithSearch(to: string, search: Record<string, unknown> | undefined): string {
  if (search === undefined) return to

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue
    params.append(key, String(value))
  }

  const query = params.toString()
  if (query === '') return to
  return `${to}${to.includes('?') ? '&' : '?'}${query}`
}

/** 默认链接：普通 `<a href>`，不把任何路由库带进公共组件 */
export const DefaultNavigationLink = forwardRef<HTMLAnchorElement, NavigationLinkProps>(
  function DefaultNavigationLink(props, ref) {
    const { to, search, children, ...rest } = props
    return (
      <a {...rest} ref={ref} href={hrefWithSearch(to, search)}>
        {children}
      </a>
    )
  },
)

/**
 * 路由链接：应用内有 common 路由内核时接管左键点击走 SPA，没有时退回普通 `<a>`。
 *
 * 这是壳层导航的默认链接。业务传了自定义 `linkComponent`（例如按语言补前缀的
 * `LocaleLink`）时以业务为准；不传也不会再退化成整页刷新。
 */
export const RouterNavigationLink = forwardRef<HTMLAnchorElement, NavigationLinkProps>(
  function RouterNavigationLink(props, ref) {
    const core = useOptionalCore()
    const { to, search, onClick, target, children, ...rest } = props

    if (core === null) {
      return (
        <a {...rest} ref={ref} href={hrefWithSearch(to, search)} target={target} onClick={onClick}>
          {children}
        </a>
      )
    }

    const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
      onClick?.(event)
      if (event.defaultPrevented) return
      if (event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (target !== undefined && target !== '_self') return

      event.preventDefault()
      core.router.navigate(to, { search })
    }

    return (
      <a {...rest} ref={ref} href={core.router.href(to, { search })} target={target} onClick={handleClick}>
        {children}
      </a>
    )
  },
)
