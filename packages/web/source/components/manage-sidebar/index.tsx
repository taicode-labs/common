import type { ReactNode } from 'react'

import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from '../../ui/sidebar.js'
import { ManageSidebarNavigation } from '../manage-sidebar-navigation/index.js'
import type { NavigationGroup } from '../manage-sidebar-navigation/index.js'
import { ManageSidebarUserMenu } from '../manage-sidebar-user-menu/index.js'
import type { ManageSidebarUserMenuProps } from '../manage-sidebar-user-menu/index.js'

export type ManageSidebarUserMenuConfig = Omit<
  ManageSidebarUserMenuProps,
  'linkComponent'
>

export interface ManageSidebarProps {
  /** 品牌区（logo + 名称）；移动端另传 mobileBrand */
  brand: ReactNode
  /**
   * 移动端品牌区，通常是只有图标/缩写的紧凑版。
   *
   * 传了它才会把 `brand` 与它在 `md` 断点前后互斥显示；不传则 `brand` 一直显示。
   * 侧栏在移动端是 Sheet 形态，同一份子节点被复用，所以这里用 CSS 断点而不是 JS 判断。
   */
  brandMobile?: ReactNode
  /** 品牌点击目标，默认 '/' */
  brandHref?: string
  groups: readonly NavigationGroup[]
  /** 用户菜单数据；位置与外观由 ManageSidebar 固定，调用方不能调整 */
  userMenu?: ManageSidebarUserMenuConfig
  /** 侧栏底部标准入口（如「返回首页」或移动端外观设置） */
  footer?: ReactNode
  /**
   * 搜索入口。
   *
   * 调用方只提供搜索按钮本身；外边距由 common 固定，业务侧不能自行调整，
   * 以免侧栏内容区的起始位置在各仓之间漂移。
   */
  search?: ReactNode
  /** 显式指定当前路径；不传时侧栏导航从路由内核读取 */
  activePath?: string
  /**
   * 分组是否可折叠（observai 的 nav 形态），透传给侧栏导航。
   *
   * 注意这**不是**侧栏自身的折叠方式：侧栏固定 `collapsible="offcanvas"`，
   * 与五个 console 现有的行为保持一致。
   */
  collapsible?: boolean
  collapsedStorageKey?: string
  /**
   * 接管链接渲染（各仓的 locale 前缀链接），同时用于品牌链接与侧栏导航。
   *
   * 必须 **转发 ref 并把收到的其余属性原样透传**：侧栏导航把这份组件交给
   * `SidebarMenuButton` 的 Slot，`className`、`data-*`、`aria-*`、事件处理器与 ref
   * 都会一并传进来，丢掉 ref 会让 tooltip 与键盘焦点拿不到真实节点。
   */
  linkComponent?: NavigationLinkComponent
}

/** 品牌区行高与 account/notice 现有实现一致 */
const BRAND_LINK_CLASS =
  'flex min-w-0 items-center gap-2 rounded-(--radius-ui-sm) text-foreground outline-none transition-opacity duration-(--motion-fast) hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring'

/**
 * Dashboard 侧栏外壳。
 *
 * 五个 console 应用的侧栏结构相同。用户菜单固定在品牌区右侧，搜索入口与底部
 * 标准入口由业务提供内容；组件自身不读用户、不发请求、不碰路由。
 *
 * 必须渲染在 `SidebarProvider` 内（侧栏导航 → `SidebarMenuButton` 依赖侧栏上下文）。
 */
export function ManageSidebar(props: ManageSidebarProps) {
  const {
    brand,
    brandMobile,
    brandHref = '/',
    groups,
    userMenu,
    footer,
    search,
    activePath,
    collapsible = false,
    collapsedStorageKey,
    linkComponent = DefaultNavigationLink,
  } = props
  const BrandLink = linkComponent

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader className="gap-2 px-3 pt-2.5 pb-2">
        <div className="flex h-(--control-sm) items-center gap-2">
          <BrandLink to={brandHref} className={BRAND_LINK_CLASS}>
            {brandMobile === undefined ? (
              brand
            ) : (
              <>
                <span className="hidden min-w-0 items-center gap-2 md:flex">{brand}</span>
                <span className="flex min-w-0 items-center gap-2 md:hidden">{brandMobile}</span>
              </>
            )}
          </BrandLink>
          {userMenu !== undefined && (
            <div className="ml-auto min-w-0">
              <ManageSidebarUserMenu {...userMenu} linkComponent={linkComponent} />
            </div>
          )}
        </div>
      </SidebarHeader>
      {search !== undefined && (
        <div className="px-3 pb-2 transition-opacity duration-(--motion-fast) ease-(--ease-standard) group-data-[collapsible=offcanvas]:opacity-0 motion-reduce:transition-none">
          {search}
        </div>
      )}
      <SidebarContent>
        <ManageSidebarNavigation
          groups={groups}
          activePath={activePath}
          collapsible={collapsible}
          collapsedStorageKey={collapsedStorageKey}
          linkComponent={linkComponent}
        />
      </SidebarContent>
      {footer !== undefined && <SidebarFooter>{footer}</SidebarFooter>}
    </Sidebar>
  )
}
