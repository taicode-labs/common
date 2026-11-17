# app 使用文档（web）

> 状态：**目标标准用法，尚未落地**。web 目前暂停在 `ServiceRegistry` + `Service`（类为键、无依赖声明）；
> 恢复迁移时按本文执行。内核 `@taicode/common-base/app` 已可用，本文只依赖它。
> 关联：[`design.md`](./design.md)（Module 图与 LayerPolicy）、
> [`../create-server/proposals/N4-boot-shared-kernel.md`](../create-server/proposals/N4-boot-shared-kernel.md)（共享模块层的决策背景）。

---

## 0. 为什么 view 也要是 Module

web 的依赖关系不只是「组件 → 服务」：一个页面会组合多个子页面，子页面又各自依赖服务。把这些关系写成
Module 的 `dependencies`，收益是具体的：

- **依赖是声明式的**：`dependencies: [signinService]` 就是该 view 能拿到的全部外部能力；拿不到就是
  编译错误，不需要靠 import 路径或 context 约定。
- **启动顺序由依赖图决定**：服务先于 view，被依赖的 view 先于组合它的 view。
- **生命周期有唯一归属**：谁创建、谁 `dispose`，不再散落在 `useEffect` 里。
- **可测**：起一个最小 app（几个模块）就能渲染，不需要 `ServiceProvider` 或全局注册表。

因此 web 的 layer 只有三层：

```ts
// source/layers.ts
import { defineLayers } from '@taicode/common-base/app'

export interface WebInputs {
  readonly env: {
    readonly apiBaseUrl: string
  }
}

export const webLayers = defineLayers<WebInputs>()({
  client: { dependsOn: [], inputs: ['env'] },
  service: { dependsOn: ['client', 'service'], inputs: [] },
  view: { dependsOn: ['service', 'view'], inputs: [] },
})
```

| layer | 放什么 | 允许依赖 | 能拿到 |
|---|---|---|---|
| `client` | HTTP 客户端、WebSocket、持久化等外部适配器 | 无 | `env` |
| `service` | MobX 状态 + 动作 + 业务规则，**不依赖 React** | `client` / `service` | 依赖的模块值 |
| `view` | React 组件（页面 / 布局 / 功能区块） | `service` / `view` | 依赖的模块值 |

规则：

- **view 不能依赖 client**。要发请求就经过 service；否则组件的依赖面会绕过业务规则。
- **service 不能依赖 view**。类型上就写不出来。
- **同层依赖允许**：service 组合 service，view 组合 view。这是页面组合与业务聚合的正常形态。
- **没有 `store` 层**。server 的 `store` 是基础设施；web 的 MobX 状态属于 service。
- **没有 `log` 输入**。web 层不声明 `inputs: ['log']`，所以 setup 里没有日志器；需要上报就走 service。

---

## 1. 目录：按功能分类，功能下按 layer 分子目录

```
source/
  app.tsx                   # 根 view + defineApp
  bootstrap.tsx             # start(app) + React 挂载
  layers.ts                 # webLayers
  platform/
    client/
      index.ts              # apiClient（唯一 HTTP 出口）
    service/
      index.ts              # 跨功能共享服务（如当前用户）
  features/
    signin/
      service/
        index.ts            # signinService（MobX）
      view/
        index.tsx           # signinView
        components/
          signin-form.tsx   # 功能私有组件，不导出 Module
      index.ts              # 导出本功能的 Module 数组
    dashboard/
      service/
        index.ts
      view/
        index.tsx
        components/
          stats-card.tsx
      index.ts
  components/               # 跨功能共享的纯展示组件（无业务依赖）
  utils/                    # 纯函数
```

规则：

1. **功能的一级子目录对应 layer**：`client/` / `service/` / `view/`。需要别的业务子目录，先在
   `webLayers` 加 layer，再建目录；`view/components/` 这类私有目录与同目录的 `index.ts` 不在此列。
2. **`index.ts` 是功能的唯一出口**，导出该功能的 Module 数组。跨功能不得深入
   `features/signin/service/xxx.js`。
3. **组件不等于 view Module**。功能私有组件放 `view/components/`，由 `view/index.tsx` 直接 import；
   只有「需要依赖注入」或「被别的 view 组合」的组件才升级成 Module。
4. **`components/` 只放无业务依赖的展示组件**。一旦需要 service，它就应该属于某个 feature。
5. **`platform/` 只放跨功能的基础设施**。只有一个功能使用的 client / service 留在该功能目录内。

---

## 2. 写一个 client

```ts
// source/platform/client/index.ts
import { defineModule } from '@taicode/common-base/app'

import { webLayers } from '../../layers.js'
import { createApiClient } from './api-client.js'

export const apiClient = defineModule(webLayers, 'client', {
  name: 'apiClient',
  dependencies: [],
  setup: ({ env }) => {
    const client = createApiClient({ baseUrl: env.apiBaseUrl })

    return {
      value: client,
      dispose: () => client.abortAll(),
    }
  },
})
```

- `env` 由 `start(app, { inputs: { env: … } })` 注入，不从 `import.meta.env` 直接读——这样测试可以换掉
  地址，模块也不必知道构建工具。
- 构造期只建对象；连接、订阅、定时器放 `init()`。
- `dispose()` 必须幂等，HMR 与卸载都会调用。

---

## 3. 写一个 service

```ts
// source/features/signin/service/index.ts
import { defineModule } from '@taicode/common-base/app'
import { makeAutoObservable, runInAction } from 'mobx'

import { apiClient } from '../../../platform/client/index.js'
import { webLayers } from '../../../layers.js'

import type { SigninInput } from '../types.js'
import type { ApiClient } from '../../../platform/client/api-client.js'

export type SigninStatus = 'idle' | 'loading' | 'error'

export class SigninService {
  status: SigninStatus = 'idle'

  constructor(private readonly api: ApiClient) {
    makeAutoObservable(this, {}, { autoBind: true })
  }

  async signIn(input: SigninInput): Promise<void> {
    this.status = 'loading'
    try {
      await this.api.post('/auth/signin', input)
      runInAction(() => {
        this.status = 'idle'
      })
    } catch (error) {
      runInAction(() => {
        this.status = 'error'
      })
      throw error
    }
  }

  dispose(): void {
    this.status = 'idle'
  }
}

export const signinService = defineModule(webLayers, 'service', {
  name: 'signinService',
  dependencies: [apiClient],
  setup: ({ deps }) => {
    const service = new SigninService(deps.apiClient)

    return {
      value: service,
      dispose: () => service.dispose(),
    }
  },
})
```

约定：

- **service 的依赖只来自 `deps`**。不要 import 单例、不要从 React context 取；构造函数拿到什么，就是它的
  全部外部能力。
- **状态用 MobX 管理**。`makeAutoObservable` 让组件通过 `observer` 自动订阅；不要手写事件总线。
- **异步动作自己维护 loading / error**，并在失败时把错误继续抛出，由 view 决定展示方式。
- **`init()` 只做一次性启动**（订阅、轮询、恢复持久化状态）；`dispose()` 取消它们并把状态复位。
- **不写 `clean()`**。web 没有测试复位阶段；用例之间的隔离靠新建 app 实例。

---

## 4. 写一个 view

```tsx
// source/features/signin/view/index.tsx
import { defineModule } from '@taicode/common-base/app'
import { observer } from 'mobx-react-lite'

import { webLayers } from '../../../layers.js'
import { signinService } from '../service/index.js'
import { SigninForm } from './components/signin-form.js'

export const signinView = defineModule(webLayers, 'view', {
  name: 'signinView',
  dependencies: [signinService],
  setup: ({ deps }) => {
    const SigninPage = observer(function SigninPage() {
      return <SigninForm service={deps.signinService} />
    })

    return { value: SigninPage }
  },
})
```

- **`value` 就是组件本身**。把它放进路由、父 view，或测试的 `render()`。
- **依赖只从 `deps` 来**。组件内部不再 `useService` / `useContext` 取服务；需要数据就接 prop，或者在
  `view/components/` 里写一个订阅该 service 的内部组件，由页面把实例传下去。
- **view 可以组合 view**：

```tsx
// source/features/dashboard/view/index.tsx
import { defineModule } from '@taicode/common-base/app'

import { webLayers } from '../../../layers.js'
import { dashboardService } from '../service/index.js'
import { statsView } from './stats-view.js'
import { recentOrdersView } from './recent-orders-view.js'

export const dashboardView = defineModule(webLayers, 'view', {
  name: 'dashboardView',
  dependencies: [dashboardService, statsView, recentOrdersView],
  setup: ({ deps }) => {
    const Stats = deps.statsView
    const RecentOrders = deps.recentOrdersView

    return {
      value: function DashboardPage() {
        return (
          <main>
            <Stats />
            <RecentOrders />
          </main>
        )
      },
    }
  },
})
```

- **局部状态不进 Module**。只服务单个组件的状态用 `useState`；需要跨组件共享才提升为 service。
  app 没有 child scope / `useLocalService` 的替代品——不要为「每次渲染一份实例」造 Module。

---

## 5. 组装与启动

功能通过 `index.ts` 导出自己的模块数组：

```ts
// source/features/signin/index.ts
import { signinService } from './service/index.js'
import { signinView } from './view/index.js'

export { signinService, signinView }
export const signinModules = [signinService, signinView] as const
```

根 view 是最后一个 view，依赖各页面：

```tsx
// source/app.tsx
import { defineApp, defineModule } from '@taicode/common-base/app'

import { webLayers } from './layers.js'
import { apiClient } from './platform/client/index.js'
import { currentUserService } from './platform/service/index.js'
import { signinModules, signinView } from './features/signin/index.js'
import { dashboardModules, dashboardView } from './features/dashboard/index.js'

const rootView = defineModule(webLayers, 'view', {
  name: 'rootView',
  dependencies: [signinView, dashboardView],
  setup: ({ deps }) => {
    const SigninPage = deps.signinView
    const DashboardPage = deps.dashboardView

    return {
      value: function Root() {
        return (
          <BrowserRouter>
            <Routes>
              <Route path="/signin" element={<SigninPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
            </Routes>
          </BrowserRouter>
        )
      },
    }
  },
})

export const app = defineApp(webLayers, [
  apiClient,
  currentUserService,
  ...signinModules,
  ...dashboardModules,
  rootView,
])
```

> `deps` 的 key 来自模块 `name`：`dependencies: [signinView]` 对应 `deps.signinView`。模块名因此
> 是声明面的一部分——重命名模块名会直接体现在消费方的类型里。

启动与挂载：

```tsx
// source/bootstrap.tsx
import { start } from '@taicode/common-base/app'
import { createRoot } from 'react-dom/client'

import { app } from './app.js'

export async function bootstrap(container: HTMLElement) {
  const handle = await start(app, {
    inputs: {
      env: { apiBaseUrl: import.meta.env.VITE_API_BASE_URL },
    },
  })

  const Root = handle.values.rootView
  const root = createRoot(container)
  root.render(<Root />)

  if (import.meta.hot) {
    import.meta.hot.dispose(async () => {
      await handle.dispose()
      root.unmount()
    })
  }

  return { handle, root }
}
```

- `start` 的失败是**整体失败**：任一模块 `setup` / `init` 抛错，已创建的模块会逆序 `dispose`，错误抛给
  调用方。用 error boundary 或启动页呈现，不要吞掉。
- 卸载 / HMR 时调用 `handle.dispose()` 并 `root.unmount()`；上面的 `import.meta.hot.dispose` 就是唯一
  的清理入口，不要再单独注册一套卸载逻辑。

- **没有 Provider 组件**，也没有 `useService`。唯一需要传递的是 `handle` 本身；测试或极少数需要动态读取
  模块值的地方，用 React context 传 `handle`，但组件仍然通过 props 接收具体依赖。

---

## 6. 测试

起一个最小的 app，只放被测模块及其依赖：

```tsx
// source/features/signin/view/index.test.tsx
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineApp, start } from '@taicode/common-base/app'

import { webLayers } from '../../../layers.js'
import { apiClient } from '../../../platform/client/index.js'
import { signinModules } from '../index.js'

const handles: Array<{ dispose(): Promise<void> }> = []

afterEach(async () => {
  await Promise.all(handles.splice(0).map(handle => handle.dispose()))
})

describe('signinView', () => {
  it('提交后调用 signin 接口', async () => {
    const app = defineApp(webLayers, [apiClient, ...signinModules])
    const handle = await start(app, {
      inputs: { env: { apiBaseUrl: 'http://test.local' } },
    })
    handles.push(handle)

    const SigninPage = handle.values.signinView
    render(<SigninPage />)

    expect(screen.getByRole('button', { name: '登录' })).toBeTruthy()
  })
})
```

- 依赖用**真实模块**替换，而不是 mock 全局注册表：换 `apiClient` 就重写那个 Module（如用假的
  `createApiClient`），其余依赖不变。
- 每个用例新建实例，结束后 `dispose()`；不要在线程间共享 MobX 状态。
- 不需要 `ServiceProvider` / `reset()`：web 没有 server 的 `clean()` 阶段。

---

## 7. 从 ServiceRegistry 迁移

现状与目标的差异：

| 现状（`ServiceRegistry`） | 目标（app Module） |
|---|---|
| 类为键，`useService(Class)` 取单例 | 模块名 + `dependencies`，值由 `setup` 直接注入 |
| 构造函数无参 | 构造函数接收依赖（由 `setup` 传入） |
| 惰性创建（首次 `get`） | `start` 时按依赖图创建 |
| `init(): Promise<boolean>`，错误被吞 | `init()` 抛错 = 启动失败 |
| 父子 registry / `useLocalService` | 无对应机制；局部状态用 React state |
| 无 dispose | `dispose()` 在卸载 / HMR 时逆序调用 |

迁移顺序：

1. 新增 `layers.ts` / `app.tsx` / `bootstrap.tsx`，先把 `platform/client` 和一个最简单的 service 改成
   Module，验证 `start` + 渲染链路。
2. 逐个 feature 迁移：`features/<feature>/service/` 导出 Module，`features/<feature>/view/` 用 Module 包
   组件，删除该 feature 里的 `ServiceProvider` / `useService`。
3. 所有 feature 迁移完成后，删除 `ServiceRegistry`、`Service`、`useService` / `useLocalService`。
4. 迁移期间**不要**让两套机制互相引用：Module 里不 import registry，registry 也不包 Module。

行为变更（迁移时需要逐条确认）：

- **初始化失败不再被吞**：原来 `init()` 抛错只把 `inited` 置 false，页面继续渲染；现在整个 app 启动失败。
- **不再有惰性**：所有模块在 `start` 时创建。重的依赖（地图、编辑器）如果在首屏不需要，应当拆到按路由
  加载的第二个 app，而不是期待 registry 的惰性。
- **不再有父子覆盖**：测试或子树需要不同实现时，新建一份 app 定义，而不是在子 registry 里覆盖。

---

## 8. 检查清单

- [ ] `features/<name>/` 下的子目录都对应 `client` / `service` / `view` 之一。
- [ ] 跨功能只 import 对方 `index.ts`；私有组件留在 `view/components/`。
- [ ] service 不 import React；view 不 import `platform/client`。
- [ ] 所有外部依赖都经 `dependencies` 注入，setup 里没有 import 单例。
- [ ] 异步动作维护 loading / error，并把错误继续抛出。
- [ ] 每个有副作用的模块实现幂等 `dispose()`；没有 `clean()`。
- [ ] 测试新建 app 实例并在结束后 `dispose()`。
