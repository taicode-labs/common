import { forwardRef } from 'react'
import type { ComponentType, ReactNode } from 'react'

import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from '../../ui/sidebar.js'
import { NavMain } from '../nav-main/index.js'
import type { NavGroup } from '../nav-main/index.js'

/** 默认链接收到的属性；自定义 `linkComponent` 需要把其余属性一并转发 */
export interface DashboardSidebarLinkProps {
  /** 目标路径（不含 locale 前缀），由调用方的链接组件自行加前缀 */
  to: string
  children: ReactNode
  className?: string
}

export interface DashboardSidebarProps {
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
  groups: readonly NavGroup[]
  /** 侧栏底部（通常是 NavUser 或「返回首页」入口） */
  footer?: ReactNode
  /**
   * 搜索入口。
   *
   * 节点原样插在 header 与内容区之间，**内边距与分隔线由调用方给**：
   * account/notice 是 `px-3 pb-2` 包一个假按钮，observai 还要额外一条
   * `SidebarSeparator`，形状差太多，common 不替调用方决定。
   */
  search?: ReactNode
  /** 传给 NavMain 的权限过滤 */
  can?: (operation: string | undefined) => boolean
  /**
   * 分组是否可折叠（observai 的 nav 形态），透传给 NavMain。
   *
   * 注意这**不是**侧栏自身的折叠方式：侧栏固定 `collapsible="offcanvas"`，
   * 与五个 console 现有的行为保持一致。
   */
  collapsible?: boolean
  collapsedStorageKey?: string
  /**
   * 接管链接渲染（各仓的 locale 前缀链接），同时用于品牌链接与 NavMain。
   *
   * 必须 **转发 ref 并把收到的其余属性原样透传**：NavMain 把这份组件交给
   * `SidebarMenuButton` 的 Slot，`className`、`data-*`、`aria-*`、事件处理器与 ref
   * 都会一并传进来，丢掉 ref 会让 tooltip 与键盘焦点拿不到真实节点。
   */
  linkComponent?: ComponentType<DashboardSidebarLinkProps>
  /** 'sidebar' 贴边（account/notice）；'inset' 圆角内嵌（expense/release/observai） */
  variant?: 'sidebar' | 'inset'
  className?: string
}

/** 默认链接额外接住 NavMain 通过 Slot 透传的 `aria-current` */
interface SidebarLinkSlotProps extends DashboardSidebarLinkProps {
  'aria-current'?: 'page' | undefined
}

/**
 * 默认链接：普通 `<a href>`，不把任何路由库带进 common。
 *
 * `forwardRef` 与属性透传都是必需的：它同时作为 NavMain 的链接组件被 Slot 使用，
 * 丢掉 ref 或属性会让高亮与键盘焦点失效。调用方自己传 `linkComponent` 时同理。
 */
const DefaultSidebarLink = forwardRef<HTMLAnchorElement, SidebarLinkSlotProps>(
  function DefaultSidebarLink(props, ref) {
    const { to, children, ...rest } = props
    return (
      <a {...rest} ref={ref} href={to}>
        {children}
      </a>
    )
  },
)

/** 品牌区行高与 account/notice 现有实现一致 */
const BRAND_LINK_CLASS =
  'flex min-w-0 items-center gap-2 rounded-(--radius-ui-sm) text-foreground outline-none transition-opacity duration-(--motion-fast) hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring'

/**
 * Dashboard 侧栏外壳。
 *
 * 五个 console 应用的侧栏结构相同、差异集中在「品牌区」「搜索入口」「底部入口」
 * 三处，所以这里只留骨架 + 三个插槽，组件自身不读用户、不发请求、不碰路由。
 *
 * 必须渲染在 `SidebarProvider` 内（`NavMain` → `SidebarMenuButton` 依赖侧栏上下文）。
 */
export function DashboardSidebar(props: DashboardSidebarProps) {
  const {
    brand,
    brandMobile,
    brandHref = '/',
    groups,
    footer,
    search,
    can,
    collapsible = false,
    collapsedStorageKey,
    linkComponent = DefaultSidebarLink,
    variant = 'sidebar',
    className,
  } = props
  const BrandLink = linkComponent

  return (
    <Sidebar
      // 只有 inset 走圆角内嵌外观；其余一律贴边。
      // 两个变体都固定 offcanvas：五个仓原本都是 offcanvas，没有 icon 折叠形态。
      variant={variant === 'inset' ? 'inset' : 'sidebar'}
      collapsible="offcanvas"
      className={className}
    >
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
        </div>
      </SidebarHeader>
      {search}
      <SidebarContent>
        <NavMain
          groups={groups}
          can={can}
          collapsible={collapsible}
          collapsedStorageKey={collapsedStorageKey}
          linkComponent={linkComponent}
        />
      </SidebarContent>
      {footer !== undefined && <SidebarFooter>{footer}</SidebarFooter>}
    </Sidebar>
  )
}
