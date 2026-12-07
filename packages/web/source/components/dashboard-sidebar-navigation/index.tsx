import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Collapsible } from 'radix-ui'

import { useOptionalPermissions } from '../../core/builtin/auth/use-permission.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useRoutePath } from '../../core/design/router/runtime/context.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'
import { isActivePath, normalizeActivePath } from './is-active-path.js'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../ui/sidebar.js'

/**
 * 侧栏导航条目。
 *
 * `url` 是不含 locale 前缀的站内路径，由 `linkComponent` 负责补前缀；
 * `operation` 是 `service:operationId` 权限键，未传 `can` 时交给应用级 auth service。
 */
export interface NavigationItem {
  title: string
  url: string
  icon?: LucideIcon
  /** 权限键；未传 `can` 时由应用级 auth service 判定 */
  operation?: string
  badge?: ReactNode
  /** 精确匹配（详情页高亮父项时用） */
  exact?: boolean
}

export interface NavigationGroup {
  key?: string
  title?: string
  items: readonly NavigationItem[]
}

export interface DashboardSidebarNavigationProps {
  /** 二选一：分组或平铺 */
  groups?: readonly NavigationGroup[]
  items?: readonly NavigationItem[]
  /** 规范化后的当前路径（不含 locale 前缀）；不传时读取路由内核的当前路径 */
  activePath?: string
  /** 权限过滤逃生口；不传时读取应用级 auth service 判定 `operation` */
  can?: (operation: string | undefined) => boolean
  /** 可折叠分组（observai 变体） */
  collapsible?: boolean
  collapsedStorageKey?: string
  /**
   * 接管链接渲染（各仓的 locale 前缀链接）。
   *
   * 必须 **转发 ref 并把收到的其余属性原样透传**：侧栏原语通过 Slot 把
   * `className`（高亮样式）、`data-*`、`aria-*`、事件处理器与 ref 一起交给子元素，
   * 丢掉 ref 会让 tooltip 与键盘焦点拿不到真实节点。
   */
  linkComponent?: NavigationLinkComponent
  className?: string
}

/** 折叠状态默认落在 observai 已在用的 key 上，避免用户偏好丢失 */
const DEFAULT_COLLAPSED_STORAGE_KEY = 'console.sidebar.collapsed-groups'

const messages = {
  'zh-CN': { collapsed_hint: '分组已收起，点击标题展开' },
  'en-US': { collapsed_hint: 'Groups collapsed — click a title to expand' },
}

function resolveGroupKey(group: NavigationGroup, index: number): string {
  if (group.key !== undefined) return group.key
  if (group.title !== undefined) return group.title
  return group.items.map(item => item.title).join('-') || String(index)
}

function readCollapsed(key: string): readonly string[] {
  try {
    if (typeof window === 'undefined') return []
    const raw = window.localStorage.getItem(key)
    const parsed: unknown = raw === null ? [] : JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    // 存储坏了、被禁用、或 JSON 不合法：当全展开，不要因为缓存读不出而挡住导航
    return []
  }
}

function writeCollapsed(key: string, collapsed: readonly string[]): void {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(key, JSON.stringify(collapsed))
  } catch {
    // 无痕模式 / 配额满：偏好存不下不影响导航本身
  }
}

interface DashboardSidebarNavigationGroupProps {
  group: NavigationGroup
  groupKey: string
  items: readonly NavigationItem[]
  activePath: string
  linkComponent: NavigationLinkComponent
  collapsible: boolean
  open: boolean
  onOpenChange: (groupKey: string, next: boolean) => void
}

function DashboardSidebarNavigationGroup(params: DashboardSidebarNavigationGroupProps) {
  const { group, groupKey, items, activePath, linkComponent, collapsible, open, onOpenChange } = params
  const Link = linkComponent

  const menu = (
    <SidebarGroupContent>
      <SidebarMenu>
        {items.map(item => {
          const isActive = isActivePath(item.url, activePath, item.exact === true)
          const Icon = item.icon

          return (
            <SidebarMenuItem key={item.url}>
              <SidebarMenuButton tooltip={item.title} isActive={isActive} asChild>
                <Link to={item.url} aria-current={isActive ? 'page' : undefined}>
                  {Icon !== undefined && <Icon />}
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
              {item.badge !== undefined && <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>}
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroupContent>
  )

  // 没有标题就没有可点的折叠触发器，只能整组常开
  if (!collapsible || group.title === undefined) {
    return (
      <SidebarGroup>
        {group.title !== undefined && <SidebarGroupLabel>{group.title}</SidebarGroupLabel>}
        {menu}
      </SidebarGroup>
    )
  }

  return (
    <Collapsible.Root open={open} onOpenChange={next => onOpenChange(groupKey, next)}>
      <SidebarGroup>
        <SidebarGroupLabel asChild>
          <Collapsible.Trigger asChild>
            <button type="button" className="w-full cursor-pointer justify-between select-none">
              <span className="truncate">{group.title}</span>
              <ChevronRightIcon
                className={mergeClassNames(
                  'size-3.5 shrink-0 transition-transform duration-200',
                  open && 'rotate-90',
                )}
              />
            </button>
          </Collapsible.Trigger>
        </SidebarGroupLabel>
        <Collapsible.Content>{menu}</Collapsible.Content>
      </SidebarGroup>
    </Collapsible.Root>
  )
}

/**
 * 侧栏主导航。
 *
 * 五个 console 应用原本各写一套，差异只在「激活判定」「权限过滤」「分组是否可折叠」
 * 三处，全部收敛成 props：
 * - 激活判定内置（locale 前缀 + 末尾斜杠归一 + 父项前缀匹配），也可用 `activePath` 覆盖；
 * - 权限过滤默认读取应用级 auth service，`can` 仅作为自定义场景的逃生口；
 * - 折叠状态写 localStorage，默认 key 与 observai 现有的一致。
 *
 * 必须渲染在 `SidebarProvider` 内（`SidebarMenuButton` 依赖侧栏上下文）。
 */
interface DashboardSidebarNavigationViewProps extends DashboardSidebarNavigationProps {
  readonly activePath: string
}

function DashboardSidebarNavigationView(props: DashboardSidebarNavigationViewProps) {
  const {
    groups,
    items,
    activePath: activePathProp,
    can,
    collapsible = false,
    collapsedStorageKey = DEFAULT_COLLAPSED_STORAGE_KEY,
    linkComponent = DefaultNavigationLink,
    className,
  } = props
  const t = useTranslate(messages)

  const resolvedGroups = useMemo<readonly NavigationGroup[]>(() => {
    if (groups !== undefined && groups.length > 0) return groups
    if (items !== undefined && items.length > 0) return [{ items }]
    return []
  }, [groups, items])

  const hasOperations = resolvedGroups.some(group => group.items.some(item => item.operation !== undefined))
  const permissions = useOptionalPermissions({ autoLoad: hasOperations })

  const visibleGroups = useMemo(() => {
    const filter = can ?? (permissions.available
      ? (operation: string | undefined) => operation === undefined || permissions.allows(operation)
      : undefined)

    return resolvedGroups
      .map((group, index) => ({
        group,
        groupKey: resolveGroupKey(group, index),
        items: filter === undefined ? group.items : group.items.filter(item => filter(item.operation)),
      }))
      .filter(entry => entry.items.length > 0)
  }, [can, permissions, resolvedGroups])

  const activePath = normalizeActivePath(activePathProp)

  const [collapsed, setCollapsed] = useState<readonly string[]>(() => readCollapsed(collapsedStorageKey))

  useEffect(() => {
    writeCollapsed(collapsedStorageKey, collapsed)
  }, [collapsed, collapsedStorageKey])

  const handleOpenChange = (groupKey: string, next: boolean) => {
    setCollapsed(current => {
      if (next) return current.filter(key => key !== groupKey)
      return current.includes(groupKey) ? current : [...current, groupKey]
    })
  }

  if (visibleGroups.length === 0) return null

  return (
    <SidebarGroup className={className}>
      <SidebarGroupContent className="flex flex-col">
        {visibleGroups.map(entry => (
          <DashboardSidebarNavigationGroup
            key={entry.groupKey}
            group={entry.group}
            groupKey={entry.groupKey}
            items={entry.items}
            activePath={activePath}
            linkComponent={linkComponent}
            collapsible={collapsible}
            open={!collapsed.includes(entry.groupKey)}
            onOpenChange={handleOpenChange}
          />
        ))}
        {collapsible && collapsed.length > 0 && (
          <p className="text-muted-foreground text-ui-2xs px-2">{t('collapsed_hint')}</p>
        )}
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/** 默认从内核读取当前路径；显式传入 `activePath` 时用于独立预览或测试 */
export function DashboardSidebarNavigation(props: DashboardSidebarNavigationProps) {
  if (props.activePath !== undefined) {
    return <DashboardSidebarNavigationView {...props} activePath={props.activePath} />
  }
  return <RouteAwareDashboardSidebarNavigation {...props} />
}

function RouteAwareDashboardSidebarNavigation(props: DashboardSidebarNavigationProps) {
  return <DashboardSidebarNavigationView {...props} activePath={useRoutePath()} />
}
