import type { ReactNode } from 'react'

import {
  isActivePath,
  normalizeActivePath,
} from '../../components/dashboard-sidebar-navigation/is-active-path.js'
import type { NavigationItem } from '../../components/dashboard-sidebar-navigation/index.js'
import { DefaultNavigationLink } from '../../components/navigation-link/index.js'
import type { NavigationLinkComponent } from '../../components/navigation-link/index.js'
import { useRoutePath } from '../../core/router.js'
import { useTranslate } from '../../core/use-translate.js'
import { Button } from '../../ui/button.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { AppLayout, AppNavigation } from '../app/index.js'

export interface AppUserLayoutProps {
  /** 'minimal' 首页浮层导航（account/expense）；'standard' 常规顶栏（release） */
  variant?: 'minimal' | 'standard'
  /** 品牌区，只放 logo / 名称；语言、主题切换等请放 `actions` */
  brand: ReactNode
  brandMobile?: ReactNode
  brandHref?: string
  /** 导航项；为空时不渲染导航 */
  navItems?: readonly NavigationItem[]
  /**
   * 规范化后的当前路径（不含 locale 前缀）；用于顶栏导航高亮。
   *
   * 不传时从路由内核读取；显式传入用于独立预览或测试。
   */
  activePath?: string
  /** 右侧动作：语言/主题切换、登录按钮等 */
  actions?: ReactNode
  /** 用户菜单；null/undefined 且给了 onSignIn 时渲染登录按钮 */
  userNav?: ReactNode
  onSignIn?: () => void
  signInLabel?: string
  footer?: ReactNode
  contentMaxWidth?: '2xl' | '4xl' | '6xl' | '7xl' | 'full'
  contentClassName?: string
  linkComponent?: NavigationLinkComponent
  children: ReactNode
}

const messages = {
  'zh-CN': { signin: '登录' },
  'en-US': { signin: 'Sign in' },
}

/** 品牌区行高与 account / expense / release 三个仓的顶栏一致 */
const BRAND_LINK_CLASS =
  'flex min-w-0 items-center gap-2 rounded-(--radius-ui-sm) text-foreground outline-none transition-opacity duration-(--motion-fast) hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring'

/**
 * 顶栏水平导航项。
 *
 * 与侧栏的 `DashboardSidebarNavigation` 不同：这里没有分组、没有折叠、没有 tooltip、没有侧栏上下文，
 * 只排一行链接，所以不复用侧栏组件。
 */
const NAV_LINK_CLASS =
  'relative flex h-full items-center gap-2 px-3 text-ui-md font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

/**
 * 命中当前路径时的样式。
 *
 * 与侧栏 `DashboardSidebarNavigation` 的 `data-active:` 完全同一组 token（`sidebar-accent`），
 * 顶栏没有侧栏那层原语，所以按条件拼进 `className`；补一条 hover 颜色，
 * 免得悬停时 `hover:text-foreground` 把高亮文字压回普通色。
 */
const NAV_LINK_ACTIVE_CLASS =
  'bg-sidebar-accent text-sidebar-accent-foreground hover:text-sidebar-accent-foreground'

/**
 * 内容区最大宽度。
 *
 * `full`（默认）不加任何宽度限制，保持各仓现有的满宽页面；其余取值都配
 * `w-full` + `mx-auto`：纵向 flex 的 `align-items: stretch` 会先把宽度压到
 * `max-w-*`，没有自动外边距就会贴左而不是居中。
 */
const CONTENT_MAX_WIDTH_CLASS: Record<
  NonNullable<AppUserLayoutProps['contentMaxWidth']>,
  string | undefined
> = {
  '2xl': 'mx-auto w-full max-w-2xl',
  '4xl': 'mx-auto w-full max-w-4xl',
  '6xl': 'mx-auto w-full max-w-6xl',
  '7xl': 'mx-auto w-full max-w-7xl',
  full: undefined,
}

/**
 * 公开站点（非登录工作台）顶栏布局。
 *
 * 五个仓的这套壳结构相同，差异只在「导航项」「右侧动作」「是否登录」三处，
 * 所以这里用 `layout/app` 的 `AppLayout` + `AppNavigation` 组一个通用壳，
 * 不重写导航条本身：
 *
 * - `variant='minimal'` 走 `floating`（首页浮层，滚动收缩）；`'standard'` 走常规顶栏；
 * - 品牌由 `brandHref`（默认 `/`）经 `linkComponent` 渲染；
 * - `navItems` 直接渲染成水平链接列表，不复用侧栏导航；
 * - 高亮判定复用 `isActivePath`（根路径只精确匹配、父路径在子路径下保持高亮、
 *   忽略末尾斜杠与 locale 前缀），`activePath` 不传时从路由内核读取；
 * - `userNav` 优先于 `onSignIn` 登录按钮。
 *
 * 本组件不读 service、不发请求，登录态由调用方以节点形式传入。
 */
interface AppUserLayoutViewProps extends AppUserLayoutProps {
  readonly activePath: string | undefined
}

function AppUserLayoutView(props: AppUserLayoutViewProps): ReactNode {
  const {
    variant = 'minimal',
    brand,
    brandMobile,
    brandHref = '/',
    navItems,
    activePath: activePathProp,
    actions,
    userNav,
    onSignIn,
    signInLabel,
    footer,
    contentMaxWidth = 'full',
    contentClassName,
    linkComponent = DefaultNavigationLink,
    children,
  } = props
  const t = useTranslate(messages)
  const Link = linkComponent
  const items = navItems ?? []
  const activePath = activePathProp === undefined ? undefined : normalizeActivePath(activePathProp)

  const brandLink = (content: ReactNode) => (
    <Link to={brandHref} className={BRAND_LINK_CLASS}>
      {content}
    </Link>
  )

  const navigation = items.length === 0 ? undefined : (
    <div className="flex h-full items-center gap-1">
      {items.map((item) => {
        const Icon = item.icon
        const active =
          activePath !== undefined && isActivePath(item.url, activePath, item.exact === true)

        return (
          <Link
            key={item.url}
            to={item.url}
            className={mergeClassNames(NAV_LINK_CLASS, active && NAV_LINK_ACTIVE_CLASS)}
            aria-current={active ? 'page' : undefined}
          >
            {Icon !== undefined && <Icon className="size-4" aria-hidden="true" />}
            <span>{item.title}</span>
          </Link>
        )
      })}
    </div>
  )

  // 登录态由调用方给：传了 userNav 就永远用 userNav，否则才回落到登录按钮
  const trailing = userNav ?? (onSignIn === undefined ? undefined : (
    <Button
      type="button"
      onClick={onSignIn}
      className="rounded-full px-5 py-2 text-ui-sm font-semibold shadow-sm"
    >
      {signInLabel ?? t('signin')}
    </Button>
  ))

  const navigationActions = actions === undefined && trailing === undefined ? undefined : (
    <div className="flex items-center gap-1">
      {actions}
      {trailing}
    </div>
  )

  const header = (
    <AppNavigation
      variant={variant === 'standard' ? 'standard' : 'floating'}
      brand={brandLink(brand)}
      navigation={navigation}
      actions={navigationActions}
      // 不传就让 AppNavigation 用桌面品牌兜底，省一层重复链接
      mobileBrand={brandMobile === undefined ? undefined : brandLink(brandMobile)}
      mobileActions={navigationActions}
    />
  )

  return (
    <AppLayout
      header={header}
      footer={footer}
      contentClassName={mergeClassNames(CONTENT_MAX_WIDTH_CLASS[contentMaxWidth], contentClassName)}
    >
      {children}
    </AppLayout>
  )
}

/** 显式 `activePath` 用于独立预览或测试；默认跟随内核当前路由 */
export function AppUserLayout(props: AppUserLayoutProps): ReactNode {
  if (props.activePath !== undefined) {
    return <AppUserLayoutView {...props} activePath={props.activePath} />
  }
  return <RouteAwareAppUserLayout {...props} />
}

function RouteAwareAppUserLayout(props: AppUserLayoutProps): ReactNode {
  return <AppUserLayoutView {...props} activePath={useRoutePath()} />
}
