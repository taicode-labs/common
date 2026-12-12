import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties, ComponentProps, ReactNode } from 'react'

import { CommandPaletteProvider } from '../../components/command-palette/provider.js'
import { BreadcrumbProvider } from '../../features/breadcrumb/provider.js'
import { SidebarInset, SidebarProvider } from '../../ui/sidebar.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import type { CommandPaletteAction } from '../../components/command-palette/types.js'

export interface ManageShellProps {
  sidebar: ReactNode
  header?: ReactNode
  children: ReactNode
  sidebarWidth?: number
  headerHeight?: number
  className?: string
}

/**
 * ManageShell — 带 SidebarProvider 的完整管理台布局壳
 * 包含响应式侧边栏 + 内容区，开箱即用
 */
export function ManageShell(props: ManageShellProps) {
  const { sidebar, header, children, sidebarWidth, headerHeight, className } = props

  const style = {
    '--sidebar-width': sidebarWidth === undefined
      ? 'var(--layout-sidebar-width)'
      : `calc(var(--spacing) * ${sidebarWidth})`,
    '--header-height': headerHeight === undefined
      ? 'var(--layout-header-height)'
      : `calc(var(--spacing) * ${headerHeight})`,
  } as CSSProperties

  return (
    <SidebarProvider style={style}>
      {sidebar}
      <SidebarInset className={mergeClassNames('min-w-0 bg-background', className)}>
        {header}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="@container/main flex min-w-0 flex-1 flex-col">{children}</div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

export interface ManageLayoutProps {
  /** 侧栏节点，通常 <ManageSidebar .../> */
  sidebar: ReactNode
  /** 顶栏节点，通常 <ManageHeader .../> */
  header: ReactNode
  children: ReactNode
  sidebarWidth?: number
  headerHeight?: number
  /** 应用级命令与文案；省略时不挂命令面板 */
  commandPalette?: ManageCommandPaletteOptions
  className?: string
}

export interface ManageCommandPaletteOptions {
  readonly commands: readonly CommandPaletteAction[]
  readonly title?: string
  readonly description?: string
  readonly placeholder?: string
  readonly emptyText?: string
  readonly hint?: string
}

/**
 * 管理台布局组合件。
 *
 * 管理台的「侧栏 + 顶栏 + 内容区」在五个仓里结构一致，只有侧栏/顶栏各自不同，
 * 所以这里只做固定组合，业务节点全部由调用方以 `sidebar` / `header` 传入：
 *
 * ```
 * BreadcrumbProvider → (commandPalette) → ManageShell → children
 * ```
 *
 * `BreadcrumbProvider` 内置是刻意的：`RouteBreadcrumb` 与
 * `useBreadcrumbContext` 都要求外层有这个 provider，各仓不该各自再包一层，
 * 否则两套 context 会让面包屑静默失效。
 *
 * 本组件不读 service、不读路由、不发请求。
 */
export function ManageLayout(props: ManageLayoutProps): ReactNode {
  const {
    sidebar,
    header,
    children,
    sidebarWidth,
    headerHeight,
    commandPalette,
    className,
  } = props

  const shell = (
    <ManageShell
      sidebar={sidebar}
      header={header}
      sidebarWidth={sidebarWidth}
      headerHeight={headerHeight}
      className={className}
    >
      {children}
    </ManageShell>
  )

  const content = commandPalette === undefined
    ? shell
    : <CommandPaletteProvider {...commandPalette}>{shell}</CommandPaletteProvider>

  return <BreadcrumbProvider>{content}</BreadcrumbProvider>
}

export interface ManageContentProps {
  title: ReactNode
  description?: ReactNode
  toolbar?: ReactNode
  filters?: ReactNode
  /**
   * 页面二级导航，例如分区 tab。与 Cloudflare 一致，它和筛选、页面动作
   * 共用内容区顶部的一行，而不是单独占据一条带底边线的导航带。
   */
  navigation?: ReactNode
  /**
   * 二级导航的层级位置。
   *
   * - `inline`（默认）：与筛选、页面动作共用一行，适合筛选就是页面主操作的小型页；
   * - `above`：单独占一行并带下边框，适合「分区 tab 与筛选属于不同层级」的页面。
   */
  navigationPosition?: 'inline' | 'above'
  children: ReactNode
  /**
   * 渲染隐藏的假输入框，防止浏览器自动填充
   * 适用于包含表单的页面
   */
  antiAutoFill?: boolean
}

interface ManageToolbarContextValue {
  target: HTMLElement | null
  register: () => () => void
}

const ManageToolbarTargetContext = createContext<ManageToolbarContextValue>({
  target: null,
  register: () => () => {},
})

export interface ManageToolbarProps {
  children: ReactNode
}

/**
 * 把详情子页面的操作上送到最近的 Manage toolbar。
 *
 * 这使子路由可以在自己的组件树里声明新建、刷新等操作，同时仍遵守
 * “页面动作放在 ManageContent.toolbar”的布局规则。
 */
export function ManageToolbar(props: ManageToolbarProps) {
  const { target, register } = useContext(ManageToolbarTargetContext)

  useEffect(() => register(), [register])

  if (!target) return null
  return createPortal(<>{props.children}</>, target)
}

export interface ManageToolbarRegionProps {
  children: ReactNode
}

/**
 * 详情内容区的局部 toolbar 落点。
 *
 * 父级 ManageContent 的 toolbar 属于整页；子路由通过这里把自己的动作
 * 留在当前内容列右上角，避免与详情页自己的头部动作混在一起。
 */
export function ManageToolbarRegion(props: ManageToolbarRegionProps) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const register = useCallback(() => () => {}, [])
  const context = useMemo(
    () => ({ target, register }),
    [register, target],
  )

  return (
    <ManageToolbarTargetContext.Provider value={context}>
      <div
        ref={setTarget}
        className="flex shrink-0 justify-end gap-2 [&:not(:empty)]:mb-2"
      />
      {props.children}
    </ManageToolbarTargetContext.Provider>
  )
}

export function ManageMain(props: ComponentProps<'div'>) {
  const { className, ...rest } = props

  return (
    <div
      className={mergeClassNames(
        'w-full min-w-0 px-(--layout-page-gutter) sm:px-(--layout-page-gutter-md)',
        className,
      )}
      {...rest}
    />
  )
}

export function ManageContent(props: ManageContentProps) {
  const {
    title,
    toolbar,
    filters,
    navigation,
    navigationPosition = 'inline',
    children,
    antiAutoFill = false,
  } = props
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null)
  const [toolbarRegistrations, setToolbarRegistrations] = useState(0)
  const registerToolbar = useCallback(() => {
    setToolbarRegistrations(current => current + 1)
    return () => setToolbarRegistrations(current => Math.max(0, current - 1))
  }, [])
  const toolbarContext = useMemo(
    () => ({ target: toolbarTarget, register: registerToolbar }),
    [registerToolbar, toolbarTarget],
  )
  const hasToolbar = toolbar !== undefined || toolbarRegistrations > 0

  return (
    <ManageToolbarTargetContext.Provider value={toolbarContext}>
      <div className="flex min-w-0 flex-1 flex-col pb-6">
        {/*
         * 页面身份已经由顶栏面包屑表达，这里不再重复一个同名的特大标题。
         * 页头只保留筛选条和页面级操作，并让它们共用一行，首屏直接进入内容。
         */}
        <h1 className="sr-only">{title}</h1>
        <div className="flex w-full flex-col gap-2 px-(--layout-page-gutter) pt-2.5 sm:px-(--layout-page-gutter-md)">
          {navigation !== undefined && navigationPosition === 'above' && (
            <div className="flex min-w-0 items-center overflow-x-auto overflow-y-hidden border-b border-(--cf-line-overlay) pb-2">
              {navigation}
            </div>
          )}
          {(navigation !== undefined || filters !== undefined || hasToolbar) && (
            <div className="flex min-w-0 flex-col gap-y-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 lg:flex-nowrap">
              {filters && <div className="min-w-0 flex-1">{filters}</div>}
              {navigation !== undefined && navigationPosition === 'inline' && (
                <div className="flex min-w-0 shrink-0 items-center overflow-x-auto overflow-y-hidden">
                  {navigation}
                </div>
              )}
              {hasToolbar && (
                <div className="flex shrink-0 flex-nowrap items-center justify-end gap-2 sm:ml-auto">
                  {toolbar}
                  <div ref={setToolbarTarget} className="contents" />
                </div>
              )}
            </div>
          )}
        </div>
        <ManageMain className="space-y-(--layout-content-gap) pt-(--layout-content-gap)">{children}</ManageMain>
        {antiAutoFill && (
          <>
            <input type="text" name="fake-username" autoComplete="off" tabIndex={-1} style={{ position: 'absolute', top: -1000, left: -1000 }} />
            <input type="password" name="fake-password" autoComplete="new-password" tabIndex={-1} style={{ position: 'absolute', top: -1000, left: -1000 }} />
          </>
        )}
      </div>
    </ManageToolbarTargetContext.Provider>
  )
}
