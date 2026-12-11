import type { ReactNode } from 'react'
import { ShieldCheckIcon } from 'lucide-react'

import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'
import { DropdownMenuItem } from '../../ui/dropdown-menu.js'

/**
 * 用户菜单里的「管理后台」入口。
 *
 * 是否渲染由调用方按权限决定；common 只负责固定排在普通菜单项之后。
 */
export interface UserMenuAdminConsole {
  href: string
  label?: string
  icon?: ReactNode
  /** 外部管理端可传 `_blank` */
  target?: string
}

export interface UserMenuAdminConsoleItemProps {
  item: UserMenuAdminConsole
  /** 默认文案由各菜单按当前语言传入 */
  defaultLabel: string
  linkComponent?: NavigationLinkComponent
}

export function UserMenuAdminConsoleItem(props: UserMenuAdminConsoleItemProps) {
  const { item, defaultLabel, linkComponent = DefaultNavigationLink } = props
  const Link = linkComponent

  return (
    <DropdownMenuItem asChild>
      <Link to={item.href} target={item.target}>
        {item.icon ?? <ShieldCheckIcon aria-hidden="true" />}
        {item.label ?? defaultLabel}
      </Link>
    </DropdownMenuItem>
  )
}
