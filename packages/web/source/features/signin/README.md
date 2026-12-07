# Signin Dialog

公共票据登录组件。登录状态、轮询、持久化和成功后的用户/权限刷新都属于应用级
`auth` service，组件本身不再创建第二套登录服务。

## 设计

- `AuthService.signin` 持有票据流程：申请登录地址、轮询结果、弹窗状态与页面刷新恢复。
- `SigninDialog` 直接读取 `useAuth()`，渲染 `auth.signin` 的状态。
- `useSignin()` 直接调用 `auth.signin.start()`，不依赖额外的 Provider 或 API 配置。
- 登录成功后，`AuthService` 强制刷新用户与权限快照，路由、菜单和按钮立即读取同一份新状态。
- 前端只负责交互与界面显隐，最终接口拦截仍由服务端 auth 完成。

## 接入

在创建 auth service 时配置票据接口：

```tsx
import { catchIt } from '@taicode/common-base'
import { AuthService } from '@taicode/common-web/services/auth'

const auth = defineService({
  name: 'auth',
  uses: [accountClient],
  create: ({ clients }) => new AuthService({
    loader: async () => {
      const [profile, permissions] = await Promise.all([
        getSelfUserProfile({ client: clients.account }),
        getSelfUserPermissionApi({ client: clients.account }),
      ])
      return {
        user: profile.data?.data ?? null,
        permissions: permissions.data?.data?.apis ?? [],
      }
    },
    signin: {
      // 两个请求由业务适配为 WebSigninTicket / WebSigninCheck
      applySignin: () => requestSigninTicket({ client: clients.account }),
      checkStatus: ticket => requestSigninStatus({
        client: clients.account,
        path: { ticketId: ticket },
      }),
      onSuccess: async token => {
        // 令牌写入 cookie 后再刷新 auth 快照
        setAuthToken(token)
      },
    },
  }),
})
```

适配层负责把后端状态映射成 `Pending` / `Finished` / `Expired` / `Cancelled`，
并保证申请结果包含 `ticket`、`signinUrl` 和 `expiredTime`。

应用仍通过 `defineWeb({ auth })` 注入同一个 service：

```tsx
export const app = defineWeb(browserPlatform, {
  services: [auth],
  auth: {
    service: auth,
    onUnauthenticated: () => '/sign-in',
    onDenied: () => '/forbidden',
  },
  shell,
  routes,
})
```

在外壳或登录页渲染一次弹窗：

```tsx
import { SigninDialog } from '@taicode/common-web/features/signin'

export function Shell(props: WebShellProps) {
  return (
    <>
      {props.children}
      <SigninDialog />
    </>
  )
}
```

需要兼容现有布局包装时也可以使用：

```tsx
<SigninDialogProvider texts={customTexts}>
  <App />
</SigninDialogProvider>
```

`SigninDialogProvider` 不再接收票据 API；它只负责同时渲染 children 与弹窗。

## 触发登录

```tsx
import { useSignin } from '@taicode/common-web/features/signin'

export function LoginButton() {
  const { signin } = useSignin()
  return <button type="button" onClick={() => void signin()}>登录</button>
}
```

`signin()` 申请票据并打开服务端下发的 `signinUrl`。调用方不能自行拼接登录地址。

## 状态

`auth.signin` 提供以下状态：

| 状态 | 含义 |
| --- | --- |
| `idle` | 没有登录流程 |
| `opening` | 正在申请票据 |
| `waiting` | 等待用户在新窗口完成登录 |
| `success` | 登录成功，auth 快照正在刷新 |
| `error` | 申请票据或完成登录失败 |
| `cancelled` | 用户取消了票据 |
| `expired` | 票据已过期 |

等待中的票据会按 `pollInterval` 自动检查；页面刷新后，未过期票据会从存储恢复并继续
轮询。成功、取消、过期或主动关闭后清理持久化状态。

## 类型

```ts
interface WebSigninTicket {
  ticket: string
  signinUrl: string
  expiredTime: string | Date
}

interface WebSigninCheck {
  status: 'Pending' | 'Finished' | 'Expired' | 'Cancelled'
  token?: string
}

interface AuthSigninOptions {
  applySignin(): Promise<CatchResult<WebSigninTicket, SigninApiError>>
  checkStatus(ticket: string): Promise<CatchResult<WebSigninCheck, SigninApiError>>
  onSuccess?(token: string): Promise<void> | void
  onCancel?(): Promise<void> | void
  pollInterval?: number
  errorAutoCloseDelay?: number
  successDisplayDuration?: number
  store?: KeyValueStore
}
```

`AuthSigninOptions` 同时包含票据请求与轮询、展示、持久化参数。

## 文案与样式

`SigninDialogTexts` 可覆盖标题、描述、按钮和轮询提示，未传字段使用当前语言的内置
文案。组件使用项目现有的 shadcn CSS 变量（`--card`、`--border`、`--brand`、
`--success`、`--danger` 等），不需要单独引入样式文件。
