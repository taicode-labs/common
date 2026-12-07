import { forwardRef, useEffect, useMemo, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Collapsible } from 'radix-ui'

import { useTranslate } from '../../core/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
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
 * `operation` 只是透传给 `can` 的凭据，本模块不解释它。
 */
export interface NavItem {
  title: string
  url: string
  icon?: LucideIcon
  /** 权限位；`can` 负责解释，common 不实现鉴权 */
  operation?: string
  badge?: ReactNode
  /** 精确匹配（详情页高亮父项时用） */
  exact?: boolean
}

export interface NavGroup {
  key?: string
  title?: string
  items: readonly NavItem[]
}

export interface NavLinkProps {
  to: string
  children: ReactNode
  className?: string
  'aria-current'?: 'page' | undefined
}

export interface NavMainProps {
  /** 二选一：分组或平铺 */
  groups?: readonly NavGroup[]
  items?: readonly NavItem[]
  /** 规范化后的当前路径（不含 locale 前缀）；不传则用 window.location.pathname 兜底 */
  activePath?: string
  /** 权限过滤；默认不过滤 */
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
  linkComponent?: ComponentType<NavLinkProps>
  className?: string
}

/** 折叠状态默认落在 observai 已在用的 key 上，避免用户偏好丢失 */
const DEFAULT_COLLAPSED_STORAGE_KEY = 'console.sidebar.collapsed-groups'

/** 五个 console 应用共用的 locale 前缀；两个语言之外的路径原样保留 */
const LOCALE_PREFIX = /^\/(?:zh-CN|en-US)(?=\/|$)/

const messages = {
  'zh-CN': { collapsed_hint: '分组已收起，点击标题展开' },
  'en-US': { collapsed_hint: 'Groups collapsed — click a title to expand' },
}

/**
 * 把路径归一成「去掉 locale 前缀、去掉末尾斜杠」的形态。
 *
 * 各仓原本各自在组件里写 `pathname.replace(/^\/(zh-CN|en-US)/, '')`，再各自处理
 * 末尾斜杠；归一集中在这里，调用方传 `activePath` 时也应该先过一遍。
 */
function normalizePath(path: string): string {
  const withoutLocale = path.replace(LOCALE_PREFIX, '')
  const withLeadingSlash = withoutLocale.startsWith('/') ? withoutLocale : `/${withoutLocale}`
  if (withLeadingSlash === '/') return '/'
  return withLeadingSlash.replace(/\/+$/, '') || '/'
}

/**
 * 条目是否高亮。
 *
 * `/` 只精确匹配（否则它是所有路径的父项，侧栏会一直亮着）；
 * 其余按路径段做前缀匹配，所以 `/manage/products` 下 `/manage` 仍然高亮，
 * 而 `/management` 不会被 `/manage` 误伤。`exact` 可以关掉前缀匹配。
 */
function isItemActive(item: NavItem, activePath: string): boolean {
  const target = normalizePath(item.url)
  if (target === '/' || item.exact === true) return activePath === target
  return activePath === target || activePath.startsWith(`${target}/`)
}

function resolveGroupKey(group: NavGroup, index: number): string {
  if (group.key !== undefined) return group.key
  if (group.title !== undefined) return group.title
  return group.items.map(item => item.title).join('-') || String(index)
}

/**
 * 默认链接：普通 `<a href>`，不把任何路由库带进 common。
 *
 * `forwardRef` 与属性透传都是必需的：侧栏原语把 `className`（高亮/悬停样式）、
 * `data-active`、`aria-current` 以及 ref 一并交给子元素，丢掉 ref 就会让
 * tooltip 与键盘焦点拿不到真实节点。调用方自己传 `linkComponent` 时同理。
 */
const DefaultNavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(function DefaultNavLink(props, ref) {
  const { to, children, ...rest } = props
  return (
    <a {...rest} ref={ref} href={to}>
      {children}
    </a>
  )
})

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

interface NavMainGroupProps {
  group: NavGroup
  groupKey: string
  items: readonly NavItem[]
  activePath: string
  linkComponent: ComponentType<NavLinkProps>
  collapsible: boolean
  open: boolean
  onOpenChange: (groupKey: string, next: boolean) => void
}

function NavMainGroup(params: NavMainGroupProps) {
  const { group, groupKey, items, activePath, linkComponent, collapsible, open, onOpenChange } = params
  const Link = linkComponent

  const menu = (
    <SidebarGroupContent>
      <SidebarMenu>
        {items.map(item => {
          const isActive = isItemActive(item, activePath)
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
 * - 权限过滤只留一个 `can` 钩子，common 不认识 access-control；
 * - 折叠状态写 localStorage，默认 key 与 observai 现有的一致。
 *
 * 必须渲染在 `SidebarProvider` 内（`SidebarMenuButton` 依赖侧栏上下文）。
 */
export function NavMain(props: NavMainProps) {
  const {
    groups,
    items,
    activePath: activePathProp,
    can,
    collapsible = false,
    collapsedStorageKey = DEFAULT_COLLAPSED_STORAGE_KEY,
    linkComponent = DefaultNavLink,
    className,
  } = props
  const t = useTranslate(messages)

  const resolvedGroups = useMemo<readonly NavGroup[]>(() => {
    if (groups !== undefined && groups.length > 0) return groups
    if (items !== undefined && items.length > 0) return [{ items }]
    return []
  }, [groups, items])

  const visibleGroups = useMemo(() => {
    return resolvedGroups
      .map((group, index) => ({
        group,
        groupKey: resolveGroupKey(group, index),
        items: can === undefined ? group.items : group.items.filter(item => can(item.operation)),
      }))
      .filter(entry => entry.items.length > 0)
  }, [can, resolvedGroups])

  const activePath = normalizePath(
    activePathProp ?? (typeof window === 'undefined' ? '/' : window.location.pathname),
  )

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
          <NavMainGroup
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
