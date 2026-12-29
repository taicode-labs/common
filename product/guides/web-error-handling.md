# Web 错误处理演示

> 对应规范：[`web-module-kernel.md`](../specs/web-module-kernel.md) 的“标准错误运行时”和“标准操作边界”。
>
> 本文只演示当前 API，不保留旧 `defineApp({ onError })` 写法。

## 1. 责任边界

| 层 | 负责 |
| --- | --- |
| client / service | 失败时抛结构化错误，不翻译、不 toast、不跳转 |
| `runtime.error.catalog` | 错误码和错误大类的多语言文案 |
| `runtime.error.policy` | 只声明跨页面例外：同步返回一个决定，不执行恢复、展示或导航 |
| `useAction` | 页面操作边界：捕获异常、维护 loading/error/data、调用统一运行时 |
| `useErrorText` / `ErrorDetails` | 局部错误展示，自动跟随当前语言 |
| 路由错误边界 | 页面渲染、loader、守卫错误的页面级兜底 |

默认消费规则：

- `global`：policy 未接管时，框架自动 toast。
- `inline`：不自动 toast，留给表单或局部区域。
- `route`：不自动 toast，由路由错误边界展示。
- `silent`：不自动展示，只执行 policy。
- `AbortError`：归为取消，不 toast，也不进入 policy。

policy 的唯一输入是原始 `error` 和 `source`。运行时不会把 `router`、`services`、
`request`、`locale`、`presentation` 或格式化函数交给 policy；策略也不支持异步和动作数组。

## 2. 先定义错误与目录

业务错误仍然使用 `UserError` / `SystemError`：

```ts
import { SystemError, UserError } from '@taicode/common-base'

export const AccountUserError = UserError.define({
  INVALID_INPUT: {} as { field?: string },
  AUTH_FAILED: {} as { operation?: string },
  TOO_MANY_REQUESTS: {} as { retryAfter?: number },
})

export const AccountSystemError = SystemError.define({
  SYSTEM_UNAVAILABLE: {} as { service?: string },
  UNKNOWN_ERROR: {},
})

export type AppErrorCode =
  | (typeof AccountUserError.types)[number]
  | (typeof AccountSystemError.types)[number]
```

错误目录负责所有面向用户的文案。错误码目录优先于 `kinds`；`null` 表示明确保留服务端文案。
目录只被框架读取，不会把错误转换成新对象。

```ts
import type { ErrorCatalog } from '@taicode/common-web/core'

export const appErrorCatalog = {
  default: {
    'zh-CN': '请求失败，请稍后重试',
    'en-US': 'The request failed. Please try again.',
  },
  kinds: {
    network: {
      'zh-CN': '网络连接失败，请检查网络后重试',
      'en-US': 'Unable to connect. Check your network and try again.',
    },
    system: {
      'zh-CN': '服务暂时不可用，请稍后重试',
      'en-US': 'The service is temporarily unavailable. Please try again later.',
    },
  },
  codes: {
    INVALID_INPUT: {
      messages: {
        'zh-CN': '提交内容不符合要求',
        'en-US': 'The submitted data is invalid.',
      },
    },
    AUTH_FAILED: {
      messages: {
        'zh-CN': '登录状态已失效，请重新登录',
        'en-US': 'Your session has expired. Please sign in again.',
      },
    },
    TOO_MANY_REQUESTS: {
      messages: {
        'zh-CN': '请求过于频繁，请稍后再试',
        'en-US': 'Too many requests. Please try again later.',
      },
    },
    SYSTEM_UNAVAILABLE: null,
    UNKNOWN_ERROR: {
      messages: {
        'zh-CN': '服务暂时不可用，请稍后重试',
        'en-US': 'The service is temporarily unavailable.',
      },
    },
  },
} satisfies ErrorCatalog
```

## 3. 在应用组合根配置 policy

policy 只写跨页面例外，不要把每个错误码都写成 `if`。

```ts
import { SystemError, UserError } from '@taicode/common-base'
import { defineApp } from '@taicode/common-web/core'
import { isHttpError } from '@taicode/common-web/utils/http-error'

import { account, session } from './services.js'
import { routes } from './routes.js'
import { i18n } from './i18n.js'
import { appErrorCatalog } from './errors.js'

export const app = defineApp({
  modules: {
    services: [account, session],
    routes,
  },
  runtime: {
    i18n,
    error: {
      catalog: appErrorCatalog,
      policy: ({ error, source }) => {
        // SSR 宿主读取 handle.errorStatus；浏览器不消费这个状态码。
        if (source === 'route' && SystemError.is(error)) {
          return { type: 'status', status: 503 }
        }

        // 会话失效只声明目标；跳转由内核 runtime 执行。
        const authFailed = (
          UserError.is(error)
          && error.type === 'AUTH_FAILED'
        ) || (
          isHttpError(error)
          && error.code === 'AUTH_FAILED'
        )
        if (authFailed) {
          return {
            type: 'navigate',
            path: '/sign-in',
            options: { replace: true },
          }
        }

        // 返回 void：继续走框架默认消费。
        // global → 自动 toast；inline / route / silent → 不自动 toast。
      },
    },
  },
})
```

`TOO_MANY_REQUESTS` 不需要 policy。只要目录里声明了它，默认全局 action 就会自动显示对应语言文案。

policy 不负责清理会话、刷新 token 或重试。认证服务应在抛错前维护自己的状态；重试属于
transport / action 边界。policy 只决定这一类错误接下来交给哪个标准消费出口。

## 4. 普通全局操作

页面不写 `try/catch`，失败默认由框架 toast。

```tsx
import { useAction, useCore } from '@taicode/common-web/core'
import { LoadingButton } from '@taicode/common-web/components/loading-button'

export function DeleteUserButton({ userId }: { readonly userId: string }) {
  const { services, toaster } = useCore<typeof app>()
  const remove = useAction({
    run: () => services.account.deleteUser(userId),
  })

  return (
    <LoadingButton
      loading={remove.loading}
      loadingText="删除中…"
      onClick={() => remove.run()}
    >
      删除用户
    </LoadingButton>
  )
}
```

需要根据结果决定后续业务流转时，只判断 `ok`：

```tsx
const result = await remove.run()
if (!result.ok) return

closeDialog()
toaster.success('已删除')
```

`result.error` 就是 `run` 抛出的原始异常，通常是 `UserError`、`SystemError` 或
`HttpError`；普通页面不需要读取它，只有后续业务流转确实依赖错误类型时才判断。

## 5. 表单内联错误

表单使用 `presentation: 'inline'`，框架不自动 toast。

```tsx
import { useState, type FormEvent } from 'react'
import { useCore, useAction } from '@taicode/common-web/core'
import { ErrorDetails } from '@taicode/common-web/components/error-details'
import { LoadingButton } from '@taicode/common-web/components/loading-button'

interface CreateUserValues {
  readonly email: string
}

export function CreateUserForm({
  onCreated,
}: {
  readonly onCreated: (user: { readonly id: string }) => void
}) {
  const { services } = useCore<typeof app>()
  const [email, setEmail] = useState('')
  const submit = useAction({
    presentation: 'inline',
    run: (values: CreateUserValues) => services.account.createUser(values),
  })

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const result = await submit.run({ email })
    if (!result.ok) return

    submit.reset()
    onCreated(result.data)
  }

  return (
    <form onSubmit={event => void handleSubmit(event)} className="space-y-4">
      <input
        type="email"
        value={email}
        onChange={event => setEmail(event.target.value)}
        disabled={submit.loading}
      />

      {submit.error !== null && (
        <ErrorDetails error={submit.error} title="创建失败" />
      )}

      <LoadingButton
        type="submit"
        loading={submit.loading}
        loadingText="创建中…"
      >
        创建用户
      </LoadingButton>
    </form>
  )
}
```

如果只需要一行文案，不需要技术详情弹窗：

```tsx
const errorText = useErrorText(submit.error, '创建失败')
return errorText === '' ? null : <p role="alert">{errorText}</p>
```

`useErrorText` 订阅当前 locale；切换语言后会自动重新格式化同一个错误。

## 6. 局部区域和重试

`ErrorDetails` 直接接收原始异常，摘要走错误目录，技术详情保留原始 `cause`、`context`
和 `stack`，不会再包一层错误对象。

```tsx
import { ErrorDetails } from '@taicode/common-web/components/error-details'
import { Button } from '@taicode/common-web/ui'

export function UsersLoadError({
  error,
  retry,
}: {
  readonly error: unknown
  readonly retry: () => void
}) {
  return (
    <ErrorDetails
      error={error}
      title="用户列表加载失败"
      action={(
        <Button type="button" size="xs" variant="ghost" onClick={retry}>
          重试
        </Button>
      )}
    />
  )
}
```

错误详情中的摘要来自同一份 catalog；未命中目录且异常自带 `message` 时会按 §14 的
优先级回退原始消息，原始异常本身仍保留在技术详情里。

## 7. 取消请求

`useAction` 自动识别 `AbortError` / `ABORT_ERR`：`error` 状态保持为空，不 toast，也不进入 policy。

```tsx
import { useRef } from 'react'
import { useCore, useAction } from '@taicode/common-web/core'

export function UserSearch() {
  const { services } = useCore<typeof app>()
  const controllerRef = useRef<AbortController | null>(null)
  const search = useAction({
    presentation: 'inline',
    run: (keyword: string, signal: AbortSignal) => (
      services.account.searchUsers(keyword, { signal })
    ),
  })

  const runSearch = (keyword: string): void => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    void search.run(keyword, controller.signal)
  }

  return (
    <div>
      <input onChange={event => runSearch(event.target.value)} />
      {search.loading && <span>搜索中…</span>}
    </div>
  )
}
```

页面仍然负责何时取消请求；`useAction` 负责取消结果的统一语义。

## 8. 并发与重置

同一个 `useAction` 连续调用时，每次调用仍返回自己的结果，但 hook 上的 `loading / error / data` 只接受最后一次调用的结算。

```tsx
const save = useAction({
  run: (value: Draft) => services.account.saveDraft(value),
})

void save.run(firstDraft)
void save.run(secondDraft)

// 即使 firstDraft 更晚返回，也不会覆盖 secondDraft 的状态。
```

关闭弹窗、切换编辑对象时调用 `reset()`：

```tsx
const close = (): void => {
  controllerRef.current?.abort()
  save.reset()
  onClose()
}
```

`reset()` 会清空 `loading / error / data`，并废弃尚未结算的调用；旧请求之后不会重新写入状态或触发框架消费。

## 9. 必须读取原始错误的情况

只有业务流转确实依赖错误类型时才读取它，并继续使用 common 已有类型守卫：

```tsx
import { UserError } from '@taicode/common-base'

const result = await submit.run(values)
if (!result.ok) {
  if (UserError.is(result.error) && result.error.type === 'INVALID_INPUT') {
    form.setFocus('email')
  }
  return
}
```

HTTP 错误继续使用 `isHttpError(result.error)`；系统错误使用 `SystemError.is(...)`。
页面不解析 `response.data`，transport 适配层在抛错前负责把 SDK 的 `{ error }` 取出。

## 10. 路由 loader / 守卫 / 渲染错误

loader 和守卫直接抛错，不需要 catch：

```tsx
export const userDetailRoute = defineRoute({
  path: '/users/:id',
  title: '用户详情',
  loader: ({ params, services }) => services.account.getUser(params.id),
  error: UserDetailError,
  component: UserDetailPage,
})
```

节点错误组件同样通过标准错误文案展示：

```tsx
import { ErrorDetails } from '@taicode/common-web/components/error-details'
import { Button } from '@taicode/common-web/ui'

import type { RouteErrorComponent } from '@taicode/common-web/core'

export const UserDetailError: RouteErrorComponent<'/users/:id'> = ({
  error,
  reset,
}) => (
  <ErrorDetails
    error={error}
    title="用户详情加载失败"
    action={(
      <Button type="button" size="xs" variant="ghost" onClick={reset}>
        重试
      </Button>
    )}
  />
)
```

- 首屏 loader / 守卫错误会以 `source: 'route'` 进入 policy；`route` 是内核默认展示位置，
  不在 policy 参数里。
- policy 返回 `void` 时不会 toast，错误仍由节点错误边界展示。
- policy 返回 `navigate` 时，可以统一跳转到登录页或错误页。
- React 渲染错误始终由最近的错误边界接管，不会再次进入全局错误策略。

## 11. 运行期未处理的 Promise 拒绝

推荐所有 UI 操作都经过 `useAction`。第三方回调确实无法接 action 时，可以让 Promise 自然拒绝：

```ts
window.setTimeout(() => {
  void services.account.refreshProfile()
}, 1_000)
```

这个拒绝会以 `source: 'async'` 进入同一个错误运行时，默认按 `global` 消费。

同步事件回调里直接 `throw` 不会进入全局错误策略，因为浏览器无法区分它与 React 渲染错误。事件处理必须使用 `useAction`，或让回调返回的 Promise 进入 reject：

```ts
onClick={() => {
  void services.account.submitOrder()
}}
```

## 12. 启动失败和 ready 降级

模块 `create` / `init` 失败时，`startApp` 仍会拒绝，但 policy 已经收到 `source: 'startup'`：

```ts
const profile = defineService({
  name: 'profile',
  create: () => ({}),
  init: async () => {
    throw new SystemError('SYSTEM_UNAVAILABLE', { service: 'profile' }, '用户服务未就绪')
  },
})
```

模块 `create` / `init` 失败时，`startApp` 会直接 reject；policy 虽然收到
`source: 'startup'`，但此时还没有返回的 handle，不能通过 `status` 动作改写响应。
SSR 宿主应捕获 `renderApp` 的 rejection 并自行返回 503；需要把状态码写入
`handle.errorStatus` 时，应针对首屏路由错误（`source: 'route'`）声明策略。

`ready` 失败不会打断应用：

```ts
if (source === 'ready') {
  return {
    type: 'toast',
    level: 'warning',
  }
}
```

如果 ready 错误只需要记录日志，policy 返回 `void` 即可；`ready` 默认是 silent。

## 13. policy 的固定边界

policy 的参数只有：

```ts
interface ErrorPolicyContext {
  readonly error: unknown
  readonly source: ErrorSource
}
```

它同步返回 `void` 或单个决定，不支持数组、Promise、自定义消息、router 调用、
service 调用或 request 判断。

### 显式静默

```ts
if (UserError.is(error) && error.type === 'ANALYTICS_FAILED') {
  return { type: 'silent' }
}
```

### 自定义级别

```ts
if (UserError.is(error) && error.type === 'TOO_MANY_REQUESTS') {
  return {
    type: 'toast',
    level: 'warning',
  }
}
```

toast 文案始终由 `runtime.error.catalog` 和当前 locale 决定，policy 只选择级别。

### SSR 状态码

```ts
if (source === 'route' && SystemError.is(error)) {
  return { type: 'status', status: 503 }
}
```

`status` 写入 `handle.errorStatus`，`renderApp` 再把它作为返回值交给 SSR 宿主。

### 跳转

```ts
return {
  type: 'navigate',
  path: '/sign-in',
  options: { replace: true },
}
```

跳转由内核 runtime 执行，policy 拿不到 router。启动阶段还没有 router 时，内核会记录
warn 并跳过跳转。

## 14. transport / SDK 适配

client 只负责把失败转换成可识别的异常，不决定展示：

```ts
export async function listUsers(input: ListUsersInput) {
  const result = await sdk.listUsers(input)
  if (result.error !== undefined) throw result.error
  return result.data
}
```

`formatError` 直接读取 common 原始错误，不创建派生对象：

- `UserError`
- `SystemError`
- `HttpError`
- SDK 的 `{ error: HttpError }` / `{ error: UserError }`
- 浏览器网络错误，例如 `TypeError('Failed to fetch')`
- `AbortError` / `ABORT_ERR`
- 普通 `Error`

service 不应该再写：

```ts
// 错误示例：业务层不要消费自己的错误。
try {
  await client.createUser(values)
} catch (error) {
  toaster.error(getErrorMessage(error))
}
```

正确写法是让异常继续抛出：

```ts
async createUser(values: CreateUserInput) {
  return client.createUser(values)
}
```

## 15. 非 React 场景

日志、测试或宿主适配层需要检查错误时，使用纯函数：

```ts
import { SystemError, UserError } from '@taicode/common-base'
import { formatError } from '@taicode/common-web/core'
import { isHttpError } from '@taicode/common-web/utils/http-error'

import { appErrorCatalog } from './errors.js'

logger.error('用户操作失败', {
  error: caught,
  code: UserError.is(caught) || SystemError.is(caught)
    ? caught.type
    : undefined,
  status: isHttpError(caught) ? caught.status : undefined,
})

const text = formatError(caught, appErrorCatalog, 'zh-CN')
```

页面组件优先使用 `useErrorText`，不要手写 locale 判断。

## 16. 测试示例

目录和格式化可以直接做纯函数测试，原始错误类型保持不变：

```ts
import { UserError } from '@taicode/common-base'
import { HttpError } from '@taicode/common-web/utils/http-error'
import { formatError } from '@taicode/common-web/core'

import { appErrorCatalog } from '../errors.js'

it('TOO_MANY_REQUESTS 使用目录文案', () => {
  const error = new UserError(
    'TOO_MANY_REQUESTS',
    { retryAfter: 30 },
    '请求过于频繁',
  )

  expect(UserError.is(error)).toBe(true)
  expect(formatError(error, appErrorCatalog, 'zh-CN'))
    .toBe('请求过于频繁，请稍后再试')

  const http = new HttpError({
    status: 400,
    code: 'TOO_MANY_REQUESTS',
    body: { status: 'TOO_MANY_REQUESTS', message: '请求过于频繁' },
    request: { method: 'POST', url: '/user/create' },
  })
  expect(http).toBeInstanceOf(HttpError)
  expect(formatError(http, appErrorCatalog, 'zh-CN'))
    .toBe('请求过于频繁，请稍后再试')
})
```

组件测试中验证框架默认 toast：

```tsx
const mount = await mountApp(app, browserPlatform, {
  container,
  env: {},
})

fireEvent.click(container.querySelector('button')!)

await waitFor(() => {
  expect(document.body.textContent).toContain('请求过于频繁，请稍后再试')
})

await mount.unmount()
```

## 17. 检查清单

- [ ] client / service 只抛错，不 toast、不跳转、不翻译。
- [ ] 所有用户可见错误码都在 `runtime.error.catalog.codes` 中声明。
- [ ] 没有业务错误码的 network / system 错误由 `runtime.error.catalog.kinds` 兜底。
- [ ] 需要原样展示服务端文案时，错误码显式写 `null`。
- [ ] policy 只接收 `error` / `source`，同步返回单个决定；返回 `void` 表示继续默认消费。
- [ ] policy 内不调用 router、service、formatter，也不负责清理、刷新或重试。
- [ ] 页面异步操作使用 `useAction`，不写 `try/catch + toast`。
- [ ] 表单使用 `presentation: 'inline'`，通过 `ErrorDetails` 或 `useErrorText` 展示。
- [ ] 页面渲染错误由路由 `error` 或内核错误边界展示。
- [ ] 取消请求保留 `AbortError` 语义，不转成普通错误。
- [ ] 不再出现 `getErrorMessage`、逐页面错误码翻译或 `defineApp({ onError })`。
