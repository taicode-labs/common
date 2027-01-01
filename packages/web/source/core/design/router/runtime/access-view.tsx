import { useEffect, useRef } from 'react'

import { openExternal } from '../../../builtin/platform/host.js'
import { Button } from '../../../../ui/button.js'
import { useOptionalRuntimeCore } from './context.js'

import type { ReactElement } from 'react'
import type { SigninService } from '../../../builtin/auth/index.js'
import type { AccessDeniedKind } from './access-error.js'

/**
 * 路由级无权限说明页。
 *
 * 保持在命中位置渲染（包在布局出口里），外壳与侧栏不会被替换掉。
 *
 * 未登录时，如果应用配置了票据登录（`auth.signin`），页面出现即自动打开登录页；
 * 登录成功后路由会自动重试被拦截的目标页面。
 */
export interface RouteAccessViewProps {
  readonly kind: AccessDeniedKind
}

/**
 * 自动流程已经打开过的票据。
 *
 * 路由重试期间可能短暂保留多个错误边界；它们共享同一个 signin service，
 * 但每个实例都会在首次 effect 中尝试拉起登录。按 service 记录最近一次自动
 * 打开的票据，避免同一张票据被并发打开多个登录窗口。
 */
const autoOpenedTicket = new WeakMap<SigninService, string>()

/**
 * 拉起票据登录。
 *
 * `reopenExisting` 仅用于用户主动点击：自动流程既有同一票据时不重复开窗。
 */
function beginSignin(signin: SigninService, reopenExisting: boolean, shouldOpen: () => boolean = () => true): void {
  const existing = signin.signinUrl
  if (existing !== null) {
    if (!reopenExisting) {
      if (!shouldOpen() || autoOpenedTicket.get(signin) === existing) return
      autoOpenedTicket.set(signin, existing)
    }
    openExternal(existing)
    return
  }

  void signin.start().then((url) => {
    if (url === null || !shouldOpen()) return
    if (!reopenExisting && autoOpenedTicket.get(signin) === url) return
    if (!reopenExisting) autoOpenedTicket.set(signin, url)
    openExternal(url)
  })
}

export function RouteAccessView(props: RouteAccessViewProps): ReactElement {
  const core = useOptionalRuntimeCore()
  const unauthenticated = props.kind === 'unauthenticated'
  const auth = unauthenticated ? core?.auth ?? null : null
  const signin = auth?.signin ?? null
  const started = useRef(false)

  // 每个拦截实例只自动触发一次：用户取消或关闭弹窗后不会反复弹出，仍可手动重试
  useEffect(() => {
    // 路由失效重试与错误边界卸载存在短暂交叠；新的拦截实例若观察到会话已经
    // 登录，不能再发起下一张票据，否则会把刚完成的登录重新变成等待态。
    if (signin === null || auth?.authenticated === true || started.current) return
    started.current = true
    beginSignin(signin, false, () => auth?.authenticated !== true)
  }, [auth, signin])

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="max-w-md space-y-2 text-center">
        <p className="text-base font-medium text-foreground">
          {unauthenticated ? '需要登录' : '无权限访问'}
        </p>
        <p className="text-sm text-muted-foreground">
          {unauthenticated
            ? '登录后即可访问该页面。'
            : '你没有访问该页面的权限，请联系管理员开通。'}
        </p>
        {signin !== null && (
          <div className="pt-2">
            <Button type="button" size="sm" onClick={() => { beginSignin(signin, true) }}>
              立即登录
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
