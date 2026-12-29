# Web 模块内核与架构原则

本文件定义 `@taicode/common-web` 的应用架构。核心目标是让业务声明一个 Web 应用、模块图和路由树，而不是自行拼装 Provider、路由库、状态容器、主题和全局错误处理。

## 内核负责什么

`defineApp({ modules, runtime })` 声明应用，`startApp` / `mountApp` / `renderApp` 在执行时显式注入平台；内核负责：

- store / client / service 模块依赖图、实例注入、生命周期、释放与 HMR 更新；
- 路由树、typed search、loader、head、应用级 guard 和导航；
- 应用级 auth、permission、错误策略、toast、主题、i18n、日志和平台注入；
- 将上述能力通过 `core` API 提供给布局路由、页面和组件。

业务应用负责 clients、services、routes、导航数据、领域模型和页面适配。全局布局写成根布局路由。路由库负责匹配与 history，但 URL 解析、序列化、guard 和导航语义由内核契约决定，不跟随第三方库默认值漂移。

不新增 `ServiceProvider`、服务注册表、`useService`、`useLocalService` 或另一套状态容器。模块图是 service 实例的唯一来源。

组合根只做装配，原则是**分散声明、集中组装**：`app.ts` 逐项 import 职责文件或目录导出的 auth / client / service / route / guard 与 i18n / error，再把它们直接填进 `modules` / `runtime`。禁止内联实现，也禁止让另一个模块统一导出整份 `modules` 或 `runtime` 再整体转交；否则依赖、顺序和所有权都会被藏在聚合层后面。

`modules` 放可组合的应用组成：`auth` 是框架固定认领的槽位，用 `defineAuth({ uses?, provider })` 声明最小协议（`loadSession`、可选 `revokeSession`、成对 `requestTicket` / `inspectTicket`），不能写成名为 `auth` 的普通 service；store / client / service 槽位既接受单个模块，也接受有序数组；`routes` / `guards` 同样支持单值或数组。`runtime` 只放内核消费的跨模块设施：`i18n` 直接是语言配置，`error`（单数）直接是错误目录与策略。不要恢复 `defineAuthService` / `defineI18n` / `defineErrorCatalog` 工厂。

## 模块分层

| 层 | 职责 | 允许依赖 | 常见错误 |
| --- | --- | --- | --- |
| `store` | 共享、带前缀/TTL/命名规则的持久化和本地缓存 | 无；接收 `env` / `platform` | 为单点读写强建 store；在 service 中直接操作 `localStorage` |
| `client` | 外部 HTTP/API 适配、SDK 绑定、base URL、错误转换 | store | 业务组件直接 import 生成的 SDK；使用全局 `fetch` |
| `service` | 跨页面业务状态、缓存、请求编排和领域动作 | store、client、其他 service | 把 Toast、路由跳转或 React 组件状态放进 service |
| route | 页面组合、URL 输入、loader、权限和导航 | 由内核注入节点数据和 core | 把 route 当模块；组件里自行重建 path/search 契约 |
| app / kernel | 组合根、guard、根布局路由、标准横切能力 | 上述模块 | 业务重复挂 Provider、Toaster、主题、i18n 或登录弹窗 |

store 是可选层。只有一处读写时直接使用注入的 `platform.storage`；需要跨页面共享、前缀、TTL 或命名规范时再封装 store。client 也是可选层，但访问网络时必须经过它。

模块通过 `defineStore` / `defineClient` / `defineService` 声明，并把依赖登记在 `uses`。类型和运行期都只暴露声明过的依赖；发现环时先拆分契约或责任，不用动态查找绕过。

## 路由树与 URL 信息架构

路由节点只有三种：

- **page**：有 `component`，渲染路径页面；有 `children` 时接收 `children` 并决定布局。
- **group**：只有 `children`，不增加视图，是纯分组。
- **redirect**：命中后直接跳转。

“布局”不是独立概念；带子路由的页面就是布局。不向业务暴露 `Outlet`，页面不要重复包一层应用壳。

### 路由与数据归属

- 顶层 path 使用绝对路径，子路由使用相对路径；`path: ''` 只用于无组件分组下的 index 页面。
- 节点组件由内核注入本节点的 `params`、`search`、`data` 和可选 `children`；参数、search、loader data 不继承父节点。
- 父节点数据要共享时，用父组件、React Context 或完整 path，不把祖先状态偷偷合并进子节点类型。
- loader 只服务自己节点；返回的数据直接进入该节点组件和动态标题，不先写共享 service 再回读，避免快速导航串页。
- 路由树是 type source：path、search、loader data、`Link`、`useNavigate` 和节点 props 都从它推导；业务不重复维护同形 interface。

### 两类路由树

- 用户工作区位于 `/`，使用 `WorkspaceLayout`。
- 管理后台位于 `/manage/*`，使用 `ManageLayout`；该前缀只放管理页面。
- 公开站点和认证入口使用应用自带轻量壳，不套业务布局。
- 一个路由只能对应一个壳；页面不能再次嵌套 `WorkspaceLayout` 或 `ManageLayout`。
- 管理入口只由 `auth.hasManagePermission` 决定，由共享用户菜单内部渲染；业务不拼 anyOf 权限白名单或自造入口。

### 稳定 path 与 typed search

浏览器 URL 是信息架构，不是服务端接口路径的机械复制：

- path 表达稳定、可发现的页面或资源分类，例如 `/manage/users/detail`。
- 业务实体主键、运行 ID、版本、筛选、分页、排序和视图模式进入该页面的 typed search，例如 `/manage/users/detail?userId=...`。
- 新业务不使用 `/users/:id`、`/manage/projects/:projectId` 这类不可预测的主键路径；参数名写 `userId`、`projectId`、`organizationId`，禁止 `id`、`uid` 等泛化缩写。
- 每个节点通过 `defineSearch` 声明自己消费的 query。未知字段丢弃，非法值进入该节点 error 槽；带默认值的字段在 URL 中省略默认状态。
- 链接使用 `<Link search>` / `useNavigate({ search })`，不手拼 `?userId=...`。
- 详情页的二级导航必须透传当前 typed search；新增子页面时验证切换、刷新、直达链接都不丢实体和筛选。
- 只有一次明确的旧 URL 重定向兼容，不在路由树中长期维护两套 canonical 地址。

面包屑严格按声明的路由树逐级展开。静态节点是可点击路由，动态实体标题读取本节点 loader data；页面说明来自 `head.description`。不建立独立的 Breadcrumb 覆盖、Provider 或页面级手写面包屑。

## Guard、认证与权限

guard 是**应用级**声明，在 `defineApp({ modules: { guards } })` 注册一次，每次导航按顺序执行。路由节点只声明 `meta` 与 `access`，不挂 guard 函数。这样新增路由不会因为忘记挂守卫而漏权。

导航顺序固定：

```text
匹配路径 -> 解析 search -> 执行 guard / access -> 执行 loader -> 加载页面 chunk -> 提交渲染
```

规则：

- guard 只处理导航级轻逻辑；需要页面数据的检查留给 loader 或 service，不能把业务取数堆进 guard。
- 新导航会中止上一次 guard 的 `signal`；旧结果不能提交。同一位置重复回调由内核去重。
- `access` 是权限的一等字段，支持 `public`、`authenticated`、`service:operationId`、AND 数组和 `{ anyOf }`。父子链按 AND 叠加，子路由不能关闭父级限制。
- 登录态、当前用户和权限快照统一由 `defineApp({ modules: { auth } })` 声明、内部编译的 `AuthService` 持有；provider 只提供会话加载、撤销和票据协议，缓存、并发、轮询与退出清理由内核负责。guard、菜单、`PermissionGuard` 和按钮都调用同一个 `authorize()` / `allows()`。
- 未认证进入应用级 guard 的登录跳转或内核登录页；无权限进入应用级 guard 的拒绝去向或内核拒绝页。loader 不应在权限拒绝前执行。
- auth 初始化完成前不能重定向为未登录，也不能闪现受保护 UI。登出、身份或租户切换时清空用户、权限与范围缓存。
- SSR 时鉴权会读取 `request` 和 cookie；`server: 'skip'` 只适用于纯浏览器逻辑，不能承担鉴权。
- 权限键必须是 `service:operationId`。`hasManagePermission` 只决定是否显示管理入口，不替代具体操作权限。

登录弹窗和票据流程属于 auth 域。provider 声明 `requestTicket` / `inspectTicket` 后，根运行时自动挂载唯一登录弹窗，业务外壳不重复渲染或再包 Provider。

## Service、状态与生命周期

不提供页面级 service。业务逻辑一律进入应用模块图中的全局 service，页面只做两件事：

1. 通过 `useCore().services` 取得应用级 service，或由父组件以 props 注入契约，再用 `useServiceState` 订阅状态；
2. 用 React state 管理纯 UI 状态，例如弹窗开关、选中项、展开状态、表单草稿和局部临时筛选。

页面内多个组件共享的纯 UI 状态用 props 或 React Context；一旦需要跨路由存活或参与业务规则，就应进入 service。不要用模块级单例绕过 `defineApp`。

状态源契约只有：

```ts
interface StateSource<State> {
  subscribe(listener: () => void): () => void
  snapshot(): State
}
```

通常继承 `StatefulService<State>`，只实现 `build()`，修改状态后 `emit()`。`subscribe` 和 `snapshot` 要保持稳定引用，状态未变时 `snapshot()` 返回同一引用。内核通过 `useServiceState` 接入 React，不要求 MobX、Zustand 或其他状态库，也不提供容器查找。

生命周期：

| 阶段 | 语义 | 失败处理 |
| --- | --- | --- |
| `create` | 按依赖创建实例 | 释放已创建模块并 reject |
| `init` | 阻塞初始化，只做依赖就绪、必须很快 | 同上 |
| 首次 React 提交 | 页面开始渲染 | — |
| `ready` | 首次提交后做预热，不阻塞首屏 | 收集到 `handle.readyErrors`，应用降级 |
| `dispose` | 卸载或 HMR 替换时逆依赖释放 | 聚合错误，不阻断其他模块 |

网络预热不放在 `init`；可放 route loader、组件 effect、service `ready` 或显式动作。StrictMode 的 effect 重放不能重复创建业务 service。

带 TTL、同 key 并发合并、迟到请求保护和加载状态的查询可继承 `CachedFetchService`；分页模型仍由业务 service 定义，内核只认 `subscribe` / `snapshot`。

## API Client、错误策略与平台

### Client 边界

- 只有 client 模块可以 import 生成的 API SDK 或第三方 API client；对外导出绑定本次装配的函数或对象。
- client 的所有请求使用 `ctx.platform.fetch` / `ctx.fetch`，禁止回落到 `globalThis.fetch`，以便 SSR、测试和非浏览器宿主替换。
- base URL、认证、超时、interceptor 和凭据在本次 `create` 中配置；需要撤销的注册在 `dispose` 清理。不要用模块级 `configured` once 标记，同一份定义必须能重复装配。
- client 负责序列化、认证头、统一错误转换和可重放重试；不显示 Toast、不跳转、不操作组件状态。
- 页面层不重新定义与 OpenAPI 冲突的响应类型；需要视图模型时在生成类型上显式转换。
- 401/403/404/409/429/5xx 映射为稳定错误类别；cache key 包含用户、租户、筛选、排序、分页等所有结果维度，身份切换失效旧 key。

### 应用级错误策略

路由渲染错误依次走本节点 `error` -> 最近祖先 `error` -> 内核兜底页。业务错误由 `defineApp({ runtime: { error } })` 的普通对象声明目录和跨页面例外：`ErrorCatalog` 提供稳定错误码文案，`ErrorPolicy` 只接收原始 `error` 与 `source`，并同步返回一个决定；执行始终由内核完成，不使用配置工厂。

- policy 返回 `void` 时走默认消费：`global` 自动 toast，`inline` / `route` / `silent` 不自动 toast；
- 返回 `{ type: 'navigate' }` 时由内核 router 跳转，不直接操作 `window.location`；
- 返回 `{ type: 'toast' }`、`silent` 或 `status` 时由内核统一消费，SSR 宿主读取 `status`；
- service 不自行 toast、跳转或重复格式化错误；页面可用 `useAction` 与 `useErrorText` 在自己的交互边界消费同一错误。

`catchIt` 用于需要显式转换或恢复的边界；捕获后原样重抛不构成处理。成功提示仍可由组件按交互场景调用 `toaster`。

### Platform 与标准能力

平台只注入三种换宿主真正需要替换的原语：

- `platform.storage`：local / session / cookie；
- `platform.fetch`：客户端请求出口；
- `platform.logger`：业务与内核统一日志出口。

内核、client 和 service 不直接访问 `localStorage`、`sessionStorage`、`document.cookie` 或全局 `fetch`。页面和 UI 原语可以使用只在浏览器存在的 DOM 能力，但非浏览器宿主必须替换 UI 层。

错误边界/Suspense、Toaster、主题、产品色板、i18n、日志、auth 登录弹窗和错误日志下载由内核按默认值挂载。业务只消费 hook、传语言包和配置 auth，不再自行挂第二套 Provider。

## Visual Ownership

common-web 拥有视觉与交互规范，业务项目只做领域适配：

- 样式、表面、字号、控件、颜色、焦点、动效和布局 token 属于 common；业务不建第二套基础组件或主题机制。
- 页面最多使用画布、卡片、灰面三层表面，不卡片套卡片；模块标题、工具条和表面由统一组件持有。
- UI 原语、通用业务组件和完整流程按 `ui/` / `components/` / `features/` 分层；组件只声明最小 service 契约，业务通过 props 提供实现。
- 公共组件自带按语言分组的 `messages`，只向应用借当前语言；业务不逐处传文案，也不要求把组件词条并入全局语言包。
- 缺公共组件时，先按公共抽象门槛判断是否应进入 common，再让业务保持薄适配；不能把业务实现类或领域模型塞进公共组件。
- 视觉改动至少验证浅色/深色、产品色板和桌面/移动端；涉及布局、滚动、菜单或点击区域时必须在真实浏览器检查。

## 架构验收

- 业务是否从 `defineApp` 组合，没有自建 Provider 栈、状态容器或第二套路由声明？
- store / client / service 边界是否正确，是否仍有页面级 service、模块级单例或隐式依赖？
- client 是否是访问生成 SDK 的唯一入口，并使用平台 `fetch`？
- route 是否只消费自己的 params/search/data，path 是否稳定，实体 ID 与筛选是否进入 typed search？
- guard/auth/permission 是否来自同一个 auth service 和 `service:operationId` 键？
- 首次加载、空、错、无权限、提交、失败恢复和窄屏交互是否完整？
- 是否复用 common 的视觉 token、表面和组件；组件文案是否可翻译？
- 组合根是否只做 import 与登记，auth/i18n/error 是否都是普通声明且没有内联业务？
- 是否完成生成物检查、typecheck/test/build 与真实浏览器关键路径验证？
