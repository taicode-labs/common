import type { ReactElement } from 'react'
import type { WebAccessDeniedKind } from './access-error.js'

/**
 * 路由级无权限说明页。
 *
 * 保持在命中位置渲染（包在布局出口里），外壳与侧栏不会被替换掉；业务可通过
 * `defineWeb({ auth: { onUnauthenticated / onDenied } })` 换成自定义跳转或页面。
 */
export interface RouteAccessViewProps {
  readonly kind: WebAccessDeniedKind
}

export function RouteAccessView(props: RouteAccessViewProps): ReactElement {
  const unauthenticated = props.kind === 'unauthenticated'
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
      </div>
    </div>
  )
}
