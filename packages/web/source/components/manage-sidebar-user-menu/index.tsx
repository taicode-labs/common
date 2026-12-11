import type { ReactNode } from 'react'
import { ChevronsUpDownIcon, LogOutIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'
import { UserMenuAdminConsoleItem } from '../user-menu-admin-console/index.js'
import type { UserMenuAdminConsole } from '../user-menu-admin-console/index.js'
import { Avatar, AvatarFallback, AvatarImage } from '../../ui/avatar.js'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu.js'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '../../ui/sidebar.js'

/** 用户菜单里的一条入口；有 `href` 走链接，否则走 `onSelect` */
export interface ManageSidebarUserMenuItem {
  label: string
  href?: string
  icon?: ReactNode
  onSelect?: () => void
}

export interface ManageSidebarUserMenuProps {
  user: { name: string; email?: string; avatar?: string }
  items?: readonly ManageSidebarUserMenuItem[]
  /** 管理后台入口；调用方按权限决定是否传入，始终排在普通菜单项之后 */
  adminConsole?: UserMenuAdminConsole
  /** 登出动作完全由调用方决定：调接口、跳转还是走路由，common 不预设 */
  onSignOut: () => void
  /** 紧凑形态（account/notice 的侧栏底部） */
  compact?: boolean
  /**
   * 接管链接渲染（各仓的 locale 前缀链接）。
   *
   * 必须 **转发 ref 并把收到的其余属性原样透传**：下拉菜单项通过 Slot 把
   * `role="menuitem"`、`tabIndex`、高亮事件与 ref 一起交给子元素，丢掉 ref 会让
   * Radix 的 roving focus 拿不到节点，键盘上下移动直接抛错。
   */
  linkComponent?: NavigationLinkComponent
  /** 头像/首字母回退文案，例如 'U' 或 'CN' */
  fallbackText?: string
  signOutLabel?: string
  className?: string
}

const messages = {
  'zh-CN': { admin_console: '管理后台', sign_out: '退出登录' },
  'en-US': { admin_console: 'Admin Console', sign_out: 'Sign out' },
}

/**
 * 侧栏底部 / 头部的用户菜单。
 *
 * 四仓的差异只有「登出方式」「跳转目标」「尺寸」，分别由 `onSignOut`、
 * `items[].href` 与 `compact` 表达；组件本身不调接口、不碰路由。
 *
 * 必须渲染在 `SidebarProvider` 内（`SidebarMenuButton` 依赖侧栏上下文）。
 */
export function ManageSidebarUserMenu(props: ManageSidebarUserMenuProps) {
  const {
    user,
    items,
    adminConsole,
    onSignOut,
    compact = false,
    linkComponent = DefaultNavigationLink,
    fallbackText,
    signOutLabel,
    className,
  } = props
  const t = useTranslate(messages)
  const Link = linkComponent

  // 头像是调用方算好的 URL；这里只负责在没有图时给出可见的兜底字符
  const initial = fallbackText ?? (user.name.charAt(0).toUpperCase() || 'U')

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <SidebarMenuButton
            asChild
            size="lg"
            className={mergeClassNames(
              'data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground',
              compact
                ? 'h-(--control-sm) w-auto max-w-[9.5rem] gap-1.5 rounded-(--radius-ui-md) px-1.5'
                : 'h-(--control-lg) rounded-(--radius-ui-md) px-2',
              className,
            )}
          >
            <DropdownMenuTrigger>
              <Avatar className={compact ? 'size-6 rounded-(--radius-ui-xs)' : 'size-7 rounded-(--radius-ui-sm)'}>
                {user.avatar !== undefined && user.avatar !== '' && (
                  <AvatarImage src={user.avatar} alt={user.name} />
                )}
                <AvatarFallback
                  className={mergeClassNames(
                    'bg-brand text-ui-2xs font-semibold text-brand-foreground',
                    compact ? 'rounded-(--radius-ui-xs)' : 'rounded-(--radius-ui-sm)',
                  )}
                >
                  {initial}
                </AvatarFallback>
              </Avatar>
              {compact ? (
                <>
                  <span className="min-w-0 truncate text-ui-sm font-medium">{user.name}</span>
                  <ChevronsUpDownIcon className="size-3 shrink-0 text-muted-foreground" />
                </>
              ) : (
                <>
                  <div className="grid flex-1 text-left leading-tight">
                    <span className="truncate text-ui-sm font-medium">{user.name}</span>
                    {user.email !== undefined && (
                      <span className="truncate text-ui-2xs text-muted-foreground">{user.email}</span>
                    )}
                  </div>
                  <ChevronsUpDownIcon className="ml-auto size-3.5 text-muted-foreground" />
                </>
              )}
            </DropdownMenuTrigger>
          </SidebarMenuButton>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-(--radius-ui-md)"
            side="bottom"
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="size-8 rounded-(--radius-ui-sm)">
                  {user.avatar !== undefined && user.avatar !== '' && (
                    <AvatarImage src={user.avatar} alt={user.name} />
                  )}
                  <AvatarFallback className="bg-brand text-ui-2xs font-semibold text-brand-foreground rounded-(--radius-ui-sm)">
                    {initial}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{user.name}</span>
                  {user.email !== undefined && (
                    <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                  )}
                </div>
              </div>
            </DropdownMenuLabel>
            {((items !== undefined && items.length > 0) || adminConsole !== undefined) && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {items?.map((item, index) => (
                    item.href === undefined ? (
                      <DropdownMenuItem key={`${item.label}-${String(index)}`} onClick={item.onSelect}>
                        {item.icon}
                        {item.label}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem key={`${item.label}-${String(index)}`} asChild onClick={item.onSelect}>
                        <Link to={item.href}>
                          {item.icon}
                          {item.label}
                        </Link>
                      </DropdownMenuItem>
                    )
                  ))}
                  {adminConsole !== undefined && (
                    <UserMenuAdminConsoleItem
                      item={adminConsole}
                      defaultLabel={t('admin_console')}
                      linkComponent={Link}
                    />
                  )}
                </DropdownMenuGroup>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSignOut}>
              <LogOutIcon />
              {signOutLabel ?? t('sign_out')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
