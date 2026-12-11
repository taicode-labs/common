import { useCallback, useSyncExternalStore } from 'react'
import { ShieldCheckIcon } from 'lucide-react'

import { useOptionalAuth } from '../../core/builtin/auth/context.js'
import { DefaultNavigationLink } from '../navigation-link/index.js'
import type { NavigationLinkComponent } from '../navigation-link/index.js'
import { DropdownMenuItem } from '../../ui/dropdown-menu.js'

/** 订阅 auth 的管理入口权限；没有 auth 或未授权时不显示。 */
export function useManageEntryVisible(): boolean {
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

export interface UserMenuManageEntryProps {
  /** 默认文案由各菜单按当前语言传入 */
  defaultLabel: string
  linkComponent?: NavigationLinkComponent
}

/** 用户菜单里的「管理后台」入口；是否显示由调用方按权限决定。 */
export function UserMenuManageEntry(props: UserMenuManageEntryProps) {
  const { defaultLabel, linkComponent = DefaultNavigationLink } = props
  const Link = linkComponent

  return (
    <DropdownMenuItem asChild>
      <Link to="/manage">
        <ShieldCheckIcon aria-hidden="true" />
        {defaultLabel}
      </Link>
    </DropdownMenuItem>
  )
}
