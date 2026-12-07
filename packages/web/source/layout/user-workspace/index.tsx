import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { LucideIcon } from 'lucide-react'

import { DashboardBreadcrumb } from '../../components/dashboard-breadcrumb/index.js'
import {
  isActivePath,
  normalizeActivePath,
} from '../../components/dashboard-sidebar-navigation/is-active-path.js'
import { RouterNavigationLink } from '../../components/navigation-link/index.js'
import type { NavigationLinkComponent } from '../../components/navigation-link/index.js'
import { useRoutePath } from '../../core/router.js'
import { useTranslate } from '../../core/use-translate.js'
import { BreadcrumbProvider } from '../../features/breadcrumb/index.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface UserWorkspaceNavigationItem {
  /** 横向一级导航展示文案 */
  readonly title: string
  /** 不含 locale 前缀的站内路径 */
  readonly url: string
  /** 可选的激活前缀；分区入口链接到子路径时使用 */
  readonly activePath?: string
  /** 可选的导航图标；文本型导航可以省略 */
  readonly icon?: LucideIcon
  /** 只做精确匹配；首页和只需要精确命中的入口使用 */
  readonly exact?: boolean
}

export interface UserWorkspaceLayoutProps {
  /** 产品品牌；通常只放 logo 或紧凑的英文品牌字 */
  readonly brand: ReactNode
  readonly brandHref?: string
  /** 品牌后的工作区、团队或当前账号入口 */
  readonly workspace?: ReactNode
  /** 横向一级导航；顺序就是页面信息架构顺序 */
  readonly navigationItems: readonly UserWorkspaceNavigationItem[]
  /** 一级导航的无障碍名称 */
  readonly navigationLabel?: string
  /** 产品导航行右侧的全局动作，例如帮助或管理端入口 */
  readonly navigationActions?: ReactNode
  /** 应用栏右侧动作：语言、主题、用户菜单等 */
  readonly headerActions?: ReactNode
  /** 内容画布顶部的面包屑；不传时使用路由驱动的 DashboardBreadcrumb */
  readonly breadcrumb?: ReactNode
  /** 把路由标题 key 翻译成展示文案；应用自定义 i18n 时由壳层注入 */
  readonly breadcrumbTranslateTitle?: (title: string) => string
  /**
   * 规范化后的当前路径；不传时跟随路由内核。
   *
   * 显式传入用于独立预览或测试。
   */
  readonly activePath?: string
  readonly linkComponent?: NavigationLinkComponent
  readonly children: ReactNode
  readonly className?: string
  readonly contentClassName?: string
}

const UserWorkspacePageActionsContext = createContext<HTMLElement | null>(null)

export interface UserWorkspacePageActionsProps {
  readonly children: ReactNode
}

/**
 * 把页面级操作放到面包屑同一行的右侧。
 *
 * 新建、刷新等动作属于页面而不属于某张表，业务页面通过这个落点声明，
 * 不需要在卡片表头里复制页面动作。
 */
export function UserWorkspacePageActions(props: UserWorkspacePageActionsProps): ReactNode {
  const target = useContext(UserWorkspacePageActionsContext)
  if (target === null) return null
  return createPortal(<>{props.children}</>, target)
}

const messages = {
  'zh-CN': { navigation_label: '用户中心导航' },
  'en-US': { navigation_label: 'User center navigation' },
}

const BRAND_LINK_CLASS =
  'flex min-w-0 items-center rounded-(--radius-ui-sm) text-foreground outline-none transition-opacity duration-(--motion-fast) hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring'

interface UserWorkspaceLayoutViewProps extends UserWorkspaceLayoutProps {
  readonly resolvedActivePath: string | undefined
}

function UserWorkspaceLayoutView(props: UserWorkspaceLayoutViewProps): ReactNode {
  const [pageActionsTarget, setPageActionsTarget] = useState<HTMLDivElement | null>(null)
  const {
    brand,
    brandHref = '/',
    workspace,
    navigationItems,
    navigationLabel,
    navigationActions,
    headerActions,
    breadcrumb,
    breadcrumbTranslateTitle,
    resolvedActivePath,
    linkComponent = RouterNavigationLink,
    children,
    className,
    contentClassName,
  } = props
  const t = useTranslate(messages)
  const Link = linkComponent
  const activePath = resolvedActivePath === undefined
    ? undefined
    : normalizeActivePath(resolvedActivePath)

  return (
    <BreadcrumbProvider>
      <UserWorkspacePageActionsContext.Provider value={pageActionsTarget}>
        <div className={mergeClassNames('flex min-h-dvh min-w-0 flex-col bg-(--cf-surface-recessed)', className)}>
          <header className="sticky top-0 z-30 bg-(--cf-surface-recessed)/95 backdrop-blur">
            <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
              <Link to={brandHref} className={BRAND_LINK_CLASS}>
                {brand}
              </Link>
              {workspace !== undefined && (
                <>
                  <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
                  <div className="min-w-0">{workspace}</div>
                </>
              )}
              {headerActions !== undefined && (
                <div className="ml-auto flex shrink-0 items-center gap-1">{headerActions}</div>
              )}
            </div>

            {navigationItems.length > 0 && (
              <div>
                <div className="mx-auto flex h-12 w-full max-w-(--layout-content-max) min-w-0 items-stretch overflow-x-auto px-(--layout-page-gutter) sm:px-(--layout-page-gutter-md)">
                  <nav
                    aria-label={navigationLabel ?? t('navigation_label')}
                    className="flex min-w-max items-stretch"
                  >
                    {navigationItems.map(item => {
                      const active = activePath !== undefined
                        && isActivePath(item.activePath ?? item.url, activePath, item.exact === true)
                      const Icon = item.icon

                      return (
                        <Link
                          key={item.url}
                          to={item.url}
                          aria-current={active ? 'page' : undefined}
                          className={mergeClassNames(
                            'relative flex h-full items-center gap-2 px-3 text-ui-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                            'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent',
                            active && 'text-foreground after:bg-foreground',
                          )}
                        >
                          {Icon !== undefined && <Icon className="size-4" aria-hidden="true" />}
                          <span>{item.title}</span>
                        </Link>
                      )
                    })}
                  </nav>
                  {navigationActions !== undefined && (
                    <div className="ml-auto flex shrink-0 items-center pl-4">{navigationActions}</div>
                  )}
                </div>
              </div>
            )}
          </header>

          <main className="@container/main flex min-h-0 min-w-0 flex-1 flex-col px-2 pb-2 sm:px-3 sm:pb-3">
            <div
              data-slot="user-workspace-content"
              className="flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-(--radius-ui-lg) border border-(--cf-line) bg-background shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
            >
              <div className="mx-auto flex w-full max-w-(--layout-content-max) min-w-0 flex-1 flex-col px-(--layout-page-gutter) pt-4 pb-10 sm:px-(--layout-page-gutter-md)">
                {breadcrumb !== false && (
                  <div className="mb-5 flex min-h-7 min-w-0 items-center gap-3">
                    <div className="min-w-0 flex-1">
                      {breadcrumb ?? <DashboardBreadcrumb translateTitle={breadcrumbTranslateTitle} />}
                    </div>
                    <div
                      ref={setPageActionsTarget}
                      className="flex shrink-0 items-center justify-end gap-2 pt-1"
                    />
                  </div>
                )}
                <div className={mergeClassNames('flex min-w-0 flex-1 flex-col gap-(--layout-content-gap)', contentClassName)}>
                  {children}
                </div>
              </div>
            </div>
          </main>
        </div>
      </UserWorkspacePageActionsContext.Provider>
    </BreadcrumbProvider>
  )
}

/**
 * 登录后的用户工作台壳。
 *
 * 参考 OpenCode Activity：顶部应用栏负责品牌和全局动作，第二条横向带只放用户中心
 * 一级导航。应用栏与导航落在略深的 chrome 底色上；内容区左右和底部留小边距，
 * 顶部与导航带相接，用 12px 圆角、1px 描边的卡片接住全部页面内容。
 * 卡片内部仍按 `--layout-content-max` 居中，是唯一滚动区。这里不提供应用级侧栏；
 * 账号设置等页面若需要二级导航，应放在页面自己的内容布局里。
 *
 * 路由面包屑由壳统一接入，业务页面只在实体名等无法由路由推导的场景使用
 * `BreadcrumbOverride`。壳持有的内容卡是唯一页面级表面，页面只在其内部用
 * `SurfaceCard` 组织活动、项目、用量等独立模块，不能再包一层页面外框。
 */
export function UserWorkspaceLayout(props: UserWorkspaceLayoutProps): ReactNode {
  if (props.activePath !== undefined) {
    return <UserWorkspaceLayoutView {...props} resolvedActivePath={props.activePath} />
  }
  return <RouteAwareUserWorkspaceLayout {...props} />
}

function RouteAwareUserWorkspaceLayout(props: UserWorkspaceLayoutProps): ReactNode {
  return <UserWorkspaceLayoutView {...props} resolvedActivePath={useRoutePath()} />
}
