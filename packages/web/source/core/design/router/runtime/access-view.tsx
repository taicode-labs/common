import { useContext, useEffect, useRef } from 'react'

import { openExternal } from '../../../builtin/platform/host.js'
import { Button } from '../../../../ui/button.js'
import { WebCoreContext } from './context.js'

import type { ReactElement } from 'react'
import type { WebSigninService } from '../../../builtin/auth/index.js'
import type { WebAccessDeniedKind } from './access-error.js'

/**
 * 路由级无权限说明页。
 *
 * 保持在命中位置渲染（包在布局出口里），外壳与侧栏不会被替换掉；业务可通过
 * `defineWeb({ auth: { onUnauthenticated / onDenied } })` 换成自定义跳转或页面。
 *
 * 未登录时，如果应用配置了票据登录（`auth.signin`）且没有关闭 `autoSignin`，
 * 页面出现即自动打开登录页；登录成功后路由会自动重试被拦截的目标页面。
 */
export interface RouteAccessViewProps {
  readonly kind: WebAccessDeniedKind
}

/** 拉起票据登录：已有票据时直接重新打开登录页，否则先申请票据 */
function beginSignin(signin: WebSigninService): void {
  const existing = signin.signinUrl
  if (existing !== null) {
    openExternal(existing)
    return
  }
  void signin.start().then((url) => {
    if (url !== null) openExternal(url)
  })
}

export function RouteAccessView(props: RouteAccessViewProps): ReactElement {
  const core = useContext(WebCoreContext)
  const unauthenticated = props.kind === 'unauthenticated'
  const signin = unauthenticated ? core?.auth?.signin ?? null : null
  const autoSignin = signin !== null && (core?.authAutoSignin ?? true)
  const started = useRef(false)

  // 每个拦截实例只自动触发一次：用户取消或关闭弹窗后不会反复弹出，仍可手动重试
  useEffect(() => {
    if (!autoSignin || signin === null || started.current) return
    started.current = true
    beginSignin(signin)
  }, [autoSignin, signin])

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
            <Button type="button" size="sm" onClick={() => { beginSignin(signin) }}>
              立即登录
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
