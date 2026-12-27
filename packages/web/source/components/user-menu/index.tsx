import { Fragment, useCallback, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ChevronsUpDownIcon, LogOutIcon, ShieldCheckIcon } from 'lucide-react'

import { useOptionalAuth } from '../../core/builtin/auth/context.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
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
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '../../ui/sidebar.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'

export interface UserMenuItem {
  readonly label: string
  readonly href?: string
  readonly icon?: ReactNode
  readonly onSelect?: () => void
}

export interface UserMenuGroup {
  readonly label?: string
  readonly items: readonly UserMenuItem[]
}

export interface UserMenuUser {
  readonly name: string
  /** 顶栏菜单头部用于区分账号；与 name 相同时自动省略 */
  readonly username?: string
  /** 侧栏菜单头部显示的联系邮箱 */
  readonly email?: string
  readonly avatar?: string
}

export interface UserMenuProps {
  /** 组件形态：顶栏只有头像触发器；侧栏显示头像、姓名并接入 Sidebar 原语 */
  readonly variant: 'header' | 'sidebar'
  readonly user: UserMenuUser
  /** 平铺入口；与 `groups` 同时传入时以 `groups` 为准 */
  readonly items?: readonly UserMenuItem[]
  readonly groups?: readonly UserMenuGroup[]
  /** 登出动作完全由调用方决定 */
  readonly onSignOut: () => void
  readonly signOutLabel?: string
  readonly fallbackText?: string
  /**
   * 接管链接渲染。实现必须转发 ref 和透传属性，否则菜单项会丢失 roving focus。
   */
  readonly linkComponent?: NavigationLinkComponent
}

const messages = {
  'zh-CN': { manage_entry: '管理后台', sign_out: '退出登录' },
  'en-US': { manage_entry: 'Admin Console', sign_out: 'Sign out' },
} as const

function useManageEntryVisible(): boolean {
  const auth = useOptionalAuth()
  const subscribe = useCallback(
    (listener: () => void) => auth?.subscribe(listener) ?? (() => {}),
    [auth],
  )
  const getSnapshot = useCallback(
    () => auth?.hasManagePermission === true,
    [auth],
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function resolveInitial(name: string, fallbackText: string | undefined): string {
  if (fallbackText !== undefined) return fallbackText
  const [first] = Array.from(name.trim())
  return first === undefined ? 'U' : first.toUpperCase()
}

interface UserMenuAvatarProps {
  readonly user: UserMenuUser
  readonly initial: string
  readonly className: string
  readonly fallbackClassName?: string
}

function UserMenuAvatar(props: UserMenuAvatarProps) {
  const { user, initial, className, fallbackClassName } = props
  return (
    <Avatar className={className}>
      {user.avatar !== undefined && user.avatar !== '' && (
        <AvatarImage src={user.avatar} alt={user.name} />
      )}
      <AvatarFallback
        className={mergeClassNames(
          'bg-brand text-ui-2xs font-semibold text-brand-foreground',
          fallbackClassName,
        )}
      >
        {initial}
      </AvatarFallback>
    </Avatar>
  )
}

interface UserMenuContentProps {
  readonly variant: UserMenuProps['variant']
  readonly user: UserMenuUser
  readonly groups: readonly UserMenuGroup[]
  readonly initial: string
  readonly linkComponent: NavigationLinkComponent
  readonly showManageEntry: boolean
  readonly onSignOut: () => void
  readonly signOutLabel: string
  readonly manageEntryLabel: string
}

function UserMenuContent(props: UserMenuContentProps) {
  const {
    variant,
    user,
    groups,
    initial,
    linkComponent: Link,
    showManageEntry,
    onSignOut,
    signOutLabel,
    manageEntryLabel,
  } = props
  const hasEntries = groups.length > 0 || showManageEntry
  const secondary = variant === 'header' ? user.username : user.email
  const showSecondary = secondary !== undefined && secondary !== '' && secondary !== user.name

  const renderItem = (item: UserMenuItem, key: string) => {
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
    <DropdownMenuContent
      className={mergeClassNames(
        variant === 'header' && 'w-56',
        variant === 'sidebar' && 'w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-(--radius-ui-md)',
      )}
      side={variant === 'sidebar' ? 'bottom' : undefined}
      align="end"
      sideOffset={4}
    >
      <DropdownMenuLabel className={mergeClassNames('font-normal', variant === 'sidebar' && 'p-0')}>
        <div
          className={mergeClassNames(
            'flex gap-2 text-left',
            variant === 'header'
              ? 'flex-col items-start gap-0.5'
              : 'items-center px-1 py-1.5 text-sm',
          )}
        >
          {variant === 'sidebar' && (
            <UserMenuAvatar
              user={user}
              initial={initial}
              className="size-8 rounded-(--radius-ui-sm)"
              fallbackClassName="rounded-(--radius-ui-sm)"
            />
          )}
          <div className={variant === 'header' ? 'min-w-0' : 'grid flex-1 text-left text-sm leading-tight'}>
            <span className="truncate text-ui-sm font-medium">{user.name}</span>
            {showSecondary && (
              <span className="truncate text-ui-2xs text-muted-foreground">{secondary}</span>
            )}
          </div>
        </div>
      </DropdownMenuLabel>

      {hasEntries && (
        <>
          <DropdownMenuSeparator />
          {groups.map((group, groupIndex) => (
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
          {showManageEntry && (
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link to="/manage">
                  <ShieldCheckIcon aria-hidden="true" />
                  {manageEntryLabel}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          )}
        </>
      )}

      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={onSignOut}>
        <LogOutIcon />
        {signOutLabel}
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}

/**
 * 顶栏 / 侧栏共用的用户菜单。
 *
 * 菜单数据结构、管理入口权限判断、链接接管和登出顺序只在这里维护；`variant`
 * 只改变触发器外壳，不再复制两套菜单内容实现。
 */
export function UserMenu(props: UserMenuProps) {
  const {
    variant,
    user,
    items,
    groups,
    onSignOut,
    signOutLabel,
    fallbackText,
    linkComponent = DefaultNavigationLink,
  } = props
  const t = useTranslate(messages)
  const showManageEntry = useManageEntryVisible()
  const initial = resolveInitial(user.name, fallbackText)

  const resolvedGroups: readonly UserMenuGroup[] =
    groups !== undefined && groups.length > 0
      ? groups.filter(group => group.items.length > 0)
      : items !== undefined && items.length > 0
        ? [{ items }]
        : []

  const content = (
    <UserMenuContent
      variant={variant}
      user={user}
      groups={resolvedGroups}
      initial={initial}
      linkComponent={linkComponent}
      showManageEntry={showManageEntry}
      onSignOut={onSignOut}
      signOutLabel={signOutLabel ?? t('sign_out')}
      manageEntryLabel={t('manage_entry')}
    />
  )

  if (variant === 'sidebar') {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <SidebarMenuButton
              asChild
              size="lg"
              className="h-(--control-sm) w-auto max-w-[9.5rem] gap-1.5 rounded-(--radius-ui-md) px-1.5 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <DropdownMenuTrigger>
                <UserMenuAvatar
                  user={user}
                  initial={initial}
                  className="size-6 rounded-(--radius-ui-xs)"
                  fallbackClassName="rounded-(--radius-ui-xs)"
                />
                <span className="min-w-0 truncate text-ui-sm font-medium">{user.name}</span>
                <ChevronsUpDownIcon className="size-3 shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
            </SidebarMenuButton>
            {content}
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative rounded-full p-0"
          aria-label={user.name}
        >
          <UserMenuAvatar user={user} initial={initial} className="size-6" />
        </Button>
      </DropdownMenuTrigger>
      {content}
    </DropdownMenu>
  )
}
