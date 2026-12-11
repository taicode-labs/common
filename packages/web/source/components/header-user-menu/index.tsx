import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { LogOutIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'
import { UserMenuAdminConsoleItem } from '../user-menu-admin-console/index.js'
import type { UserMenuAdminConsole } from '../user-menu-admin-console/index.js'
import { Avatar, AvatarFallback, AvatarImage } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu.js'

/** 用户菜单里的一条入口；有 `href` 走链接，否则走 `onSelect` */
export interface HeaderUserMenuItem {
  label: string
  href?: string
  icon?: ReactNode
  onSelect?: () => void
}

/** 分组菜单（account / expense 的「管理」分组形态） */
export interface HeaderUserMenuGroup {
  label?: string
  items: readonly HeaderUserMenuItem[]
}

export interface HeaderUserMenuProps {
  /** `nickname` 优先显示；没有就退回 `username` */
  user: { nickname?: string; username: string; avatar?: string }
  /**
   * 平铺菜单项。
   *
   * 与 `groups` 二选一；两个都传时**以 `groups` 为准**，`items` 被忽略。
   */
  items?: readonly HeaderUserMenuItem[]
  /** 分组菜单，每组可带一个小标题 */
  groups?: readonly HeaderUserMenuGroup[]
  /** 管理后台入口；调用方按权限决定是否传入，始终排在普通菜单项之后 */
  adminConsole?: UserMenuAdminConsole
  /** 登出动作完全由调用方决定：调接口、跳转还是走路由，common 不预设 */
  onSignOut: () => void
  signOutLabel?: string
  /**
   * 接管链接渲染（各仓的 locale 前缀链接）。
   *
   * 必须 **转发 ref 并把收到的其余属性原样透传**：下拉菜单项通过 Slot 把
   * `role="menuitem"`、`tabIndex`、高亮事件与 ref 一起交给子元素，丢掉 ref 会让
   * Radix 的 roving focus 拿不到节点，键盘上下移动直接抛错。
   */
  linkComponent?: NavigationLinkComponent
  className?: string
}

const messages = {
  'zh-CN': { admin_console: '管理后台', sign_out: '退出登录' },
  'en-US': { admin_console: 'Admin Console', sign_out: 'Sign out' },
}

/** 显示名：`nickname` 为空串也算没有，退回 `username` */
function displayName(user: HeaderUserMenuProps['user']): string {
  const nickname = user.nickname ?? ''
  return nickname === '' ? user.username : nickname
}

/**
 * 首字母兜底。
 *
 * 用 `Array.from` 而不是 `charAt(0)`：姓名以 emoji 或其它代理对字符开头时，
 * 按 UTF-16 码元截取会留下半个字符。也不用 `utils/avatar`——那里是给服务端
 * 头像地址用的，顶栏只需要一个字形。
 */
function initialOf(name: string): string {
  const [first] = Array.from(name.trim())
  return first === undefined ? 'U' : first.toUpperCase()
}

/**
 * 顶栏用户菜单。
 *
 * 与侧栏的 `ManageSidebarUserMenu` 是两个形态，别混用：
 * - 这里是顶栏按钮 + 下拉，**不显示 email**，只显示 nickname/username；
 * - 不依赖 `SidebarProvider`，可以直接放进 `ManageHeader` 的 `actions`。
 *
 * 四个仓的差异只有「菜单项」「登出方式」「跳转目标」，分别由 `items` / `groups`、
 * `onSignOut`、`items[].href` 表达；组件本身不调接口、不碰路由、不判权限
 * （「管理」分组要不要出现由调用方决定，组内为空就别传）。
 */
export function HeaderUserMenu(props: HeaderUserMenuProps) {
  const {
    user,
    items,
    groups,
    adminConsole,
    onSignOut,
    signOutLabel,
    linkComponent = DefaultNavigationLink,
    className,
  } = props
  const t = useTranslate(messages)
  const Link = linkComponent

  const name = displayName(user)
  const initial = initialOf(name)

  // groups 优先；只传 items 时包成一个无标题分组，渲染路径只有一条
  const resolvedGroups: readonly HeaderUserMenuGroup[] =
    groups !== undefined && groups.length > 0
      ? groups
      : items !== undefined && items.length > 0
        ? [{ items }]
        : []

  const renderItem = (item: HeaderUserMenuItem, key: string) => {
    if (item.href === undefined) {
      return (
        <DropdownMenuItem key={key} onClick={item.onSelect}>
          {item.icon}
          {item.label}
        </DropdownMenuItem>
      )
    }

    return (
      <DropdownMenuItem key={key} asChild onClick={item.onSelect}>
        <Link to={item.href}>
          {item.icon}
          {item.label}
        </Link>
      </DropdownMenuItem>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={mergeClassNames('relative rounded-full p-0', className)}
          aria-label={name}
        >
          <Avatar className="size-(--control-sm)">
            {user.avatar !== undefined && user.avatar !== '' && (
              <AvatarImage src={user.avatar} alt={name} />
            )}
            <AvatarFallback className="bg-brand text-ui-2xs font-semibold text-brand-foreground">
              {initial}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col gap-0.5">
            <span className="truncate text-ui-sm font-medium">{name}</span>
            {/* 显示名就是 username 时不必重复一遍 */}
            {name !== user.username && (
              <span className="truncate text-ui-2xs text-muted-foreground">{user.username}</span>
            )}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {resolvedGroups.map((group, groupIndex) => (
          <Fragment key={group.label ?? String(groupIndex)}>
            {group.label !== undefined && (
              <DropdownMenuLabel className="text-ui-2xs text-muted-foreground">
                {group.label}
              </DropdownMenuLabel>
            )}
            <DropdownMenuGroup>
              {group.items.map((item, index) =>
                renderItem(item, `${group.label ?? String(groupIndex)}-${String(index)}`),
              )}
            </DropdownMenuGroup>
          </Fragment>
        ))}
        {adminConsole !== undefined && (
          <DropdownMenuGroup>
            <UserMenuAdminConsoleItem
              item={adminConsole}
              defaultLabel={t('admin_console')}
              linkComponent={Link}
            />
          </DropdownMenuGroup>
        )}
        <DropdownMenuSeparator />
        {/* 登出只调回调：跳 /sign-out 还是清 token 由各仓决定 */}
        <DropdownMenuItem onClick={onSignOut}>
          <LogOutIcon />
          {signOutLabel ?? t('sign_out')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
