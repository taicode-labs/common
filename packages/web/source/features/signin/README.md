# Signin Dialog

公共票据登录组件。登录状态、轮询、持久化和成功后的用户/权限刷新都属于应用级
`auth` service，组件本身不再创建第二套登录服务。

## 设计

- `DefaultAuthService.signin` 持有票据流程：申请登录地址、轮询结果、弹窗状态与页面刷新恢复。
- 根运行时在 `auth.signin` 存在时自动挂载唯一的登录弹窗，业务外壳和页面不再渲染 `SigninDialog`。
- 登录弹窗直接读取 `useAuth()`，渲染 `auth.signin` 的状态；弹窗实现不是公开 API。
- `useSignin()` 直接调用 `auth.signin.start()`，不依赖额外的 Provider 或 API 配置。
- 登录成功后，`DefaultAuthService` 强制刷新用户与权限快照，路由、菜单和按钮立即读取同一份新状态。
- 会话已认证时会自动关闭登录弹窗，包括页面刷新后恢复出的「等待登录」状态，避免成功登录后再次闪出弹窗。
- 前端只负责交互与界面显隐，最终接口拦截仍由服务端 auth 完成。

## 接入

在创建 auth service 时配置票据接口：

```tsx
import { catchIt } from '@taicode/common-base'
import { DefaultAuthService } from '@taicode/common-web/core'

import type { AuthConfig } from '@taicode/common-web/core'

export const auth = {
  uses: [accountClient] as const,
  onUnauthenticated: () => '/sign-in',
  onDenied: () => '/forbidden',
  autoSignin: true,
  create: ({ clients }) => new DefaultAuthService({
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
      // 两个请求由业务适配为 SigninTicket / SigninCheckResult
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
} satisfies AuthConfig<[typeof accountClient]>
```

适配层负责把后端状态映射成 `Pending` / `Finished` / `Expired` / `Cancelled`，
并保证申请结果包含 `ticket`、`signinUrl` 和 `expiredTime`。

应用把同一份配置登记到 `config.auth`：

```tsx
export const app = defineApp({
  layers: {
    routes,
  },
  config: {
    auth,
    shell,
  },
})
```

登录弹窗由 common 根运行时统一挂载：配置了 `auth.signin` 就自动创建，业务外壳、登录页和
`defineApp` 调用处都不需要再渲染 `SigninDialog` 或包一层 Provider。这样页面刷新后的票据
恢复、自动登录页和手动 `useSignin()` 始终共用同一个弹窗实例。

## 触发登录

```tsx
import { useSignin } from '@taicode/common-web/features/signin'

export function LoginButton() {
  const { signin } = useSignin()
  return <button type="button" onClick={() => void signin()}>登录</button>
}
```

`signin()` 申请票据并打开服务端下发的 `signinUrl`。调用方不能自行拼接登录地址。

## 自动登录页

配置了票据登录后，内置「需要登录」页默认会自动拉起登录流程：

- `config.auth.autoSignin` 默认开启，可显式设为 `false`。
- 只有内核内置的「需要登录」页会触发；配置了 `onUnauthenticated` 的业务跳转不受影响。
- 如果已有未过期的 `signinUrl`，直接重新打开该地址；否则先调用 `start()` 申请票据。
- 每个被拦截的路由实例只自动触发一次。用户取消或关闭弹窗后不会反复弹出，仍可点页面上的
  「立即登录」手动重试。
- 登录成功后 auth 快照刷新，内核会自动重试原目标路由，不需要业务再写回跳逻辑。

```tsx
export const auth = {
  autoSignin: false,
  create: ({ clients }) => createAuthService(clients),
} satisfies AuthConfig

export const app = defineApp({
  layers: {
    routes,
  },
  config: { auth },
})
```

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
interface SigninTicket {
  ticket: string
  signinUrl: string
  expiredTime: string | Date
}

interface SigninCheckResult {
  status: 'Pending' | 'Finished' | 'Expired' | 'Cancelled'
  token?: string
}

interface AuthSigninOptions {
  applySignin(): Promise<CatchResult<SigninTicket, SigninApiError>>
  checkStatus(ticket: string): Promise<CatchResult<SigninCheckResult, SigninApiError>>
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

登录弹窗使用内核 i18n 的当前语言和内置文案，不再向业务暴露文案覆盖接口。组件使用项目
现有的 shadcn CSS 变量（`--card`、`--border`、`--brand`、`--success`、`--danger` 等），
不需要单独引入样式文件。
