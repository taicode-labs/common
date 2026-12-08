# notice 试点：core 设计缺口

状态：记录于 2026-11-28。试点分支 `notice#feat/upgrade-common-v4`（PR #8），内核分支
`feat/web-module-kernel`。

与 `kernel-audit.md` 互补：那边是「内核实现与设计文档不一致」的边界用例（demo 实验台），
这边是「内核契约在真实业务里不够用」——迁移到 kernel 之后业务仍然要自己补、或者补得
很别扭的地方。每一条都给出现象、涉及的代码位置和建议；标「文档」的地方指
`module-kernel.md` 的对应小节。

> 本轮已按试点反馈调整的部分：client 拆成「一个服务一个 client」（`accountClient` /
> `noticeClient`），不再合并成一个 `http`；service 显式 `uses` 自己所属的 client；模板
> 预览、落地页取用户、跨服务登录票据都收进 service，界面不再直调生成的 SDK。
> C1 的注入问题与 C3 的错误语义在拆分后仍然存在。
>
> 2026-11-28 逐条确认了处理决定（见总表「决定」列与每条的「决定」段）：采纳 C1 / C3 /
> C4 / C6 / C9，不采纳 C2 / C5 / C7 / C8。采纳项对应的契约已写进 `module-kernel.md`，
> 标「已定、未实现」的以代码为准。C1 的 `ctx.fetch` 注入、C6 的 service `env` 与 C3 的
> 应用级错误策略已落地（notice 侧也已按 C3 改造）；C1 的 lint 约束以及 C4 / C9 仍待实现。

## 结论总表

| # | 问题 | 严重度 | 决定（2026-11-28） |
| --- | --- | --- | --- |
| C1 | client 层不能真正注入：SDK 是模块级单例，`uses` 只保证顺序 | 高 | 采纳：强制经 ctx 使用 client，请求统一走 `platform.fetch` |
| C2 | `uses` 同时承担「装配顺序」和「消费依赖」，两者被混为一谈 | 中高 | 不采纳：`uses` 双语义保留，不拆 API |
| C3 | client 承担展示副作用（跳 `/setup`），错误只认 `{status,message}` | 中 | 采纳：core 统一 router 与应用级错误策略 |
| C4 | 没有异步查询原语，列表 / 分页 / 加载态在每个应用重写 | 高 | 采纳：抽成 service 可复用的工具，不进内核层 |
| C5 | SSR 有骨架没有数据：loader 与 service 之间没有脱水 / 注水契约 | 中 | 不采纳：SSR 支持不等于本轮接注水 |
| C6 | `env` 只有 store / client 能读，service 要不到 | 中 | 采纳：`env` 开放给 service |
| C7 | store 层在真实项目里空转 | 低 | 不采纳：store 保持可选 |
| C8 | 跨层同名（`clients.account` / `services.account`）靠约定区分 | 低 | 不采纳：层前缀已足够，不加后缀 |
| C9 | 产品化缺口：`t` 无 key 校验、错误只有日志、`toaster` 悬空 | 低 | 采纳：由 core 统一提供 |

## C1 client 层不能真正注入

**现象**

notice 的两个生成客户端（`notice: packages/console/source/clients/account/client.gen.ts`、
`.../notice/client.gen.ts`）各导出一个模块级 `client` 单例；SDK 函数的签名是
`fn({ client })`，函数体里是 `options?.client ?? client`。也就是说，`defineClient` 的
`create` 返回什么，**只有调用方显式传进 SDK 才生效**。notice 的 14 个 service 都声明了
所属 client（`uses: [accountClient]` / `[noticeClient]`），但只有 `email-provider` 一处
真正读了 `ctx.clients.notice`（发原始统计请求）；其余构造时用的是模块级导入的 SDK 函数，
`uses` 在它们那里只交换了 create 顺序。

**原因**

内核的 client 契约（`core/define.ts` 的 `WebClientModule`）是「一个值 + 装配顺序」，
不是「把适配器交给消费者」。对生成代码、第三方 SDK 这类闭包单例，业务适配层没有办法
在被注入时替换实例，只能改全局配置：

```ts
let configured = false
function configure(baseUrl: string): void {
  if (configured) return
  configured = true
  client.interceptors.response.use(errorInterceptor)
  client.setConfig({ baseUrl: baseUrl + '/account', credentials: 'include', throwOnError: true })
}
```

这段代码在单次装配下没问题，但 `defineWeb` 的设计允许同一份定义多次装配（`renderWeb`
每个请求装配一次，测试里换 env 重跑也是），而模块级 `configured` 和 `client.setConfig`
是全局的：第二次装配会沿用第一次的 `baseUrl`，`dispose` 也清不掉拦截器。

**还有一个平台断层**

`platform.fetch` 在 `module-kernel.md` 8.5 里明确写了「业务 client 只依赖
`ctx.platform.fetch`」，但 hey-api 的 `createClient` 默认用 `globalThis.fetch`，试点没有
把它接上。SSR、测试替身、非浏览器宿主里换 fetch 的入口因此不存在。

**建议**

1. client 模块的返回值必须是「本次装配的 client 实例」，业务适配层显式把它传给 SDK
   （`fn({ client })`），内核文档里写清「全局单例 SDK 只能靠 `configure` / `dispose`
   模拟隔离，且不支持多次装配」，不要让人误以为 `uses` 已经完成了注入。
2. `defineClient` 的 `create` 上下文补 `fetch`（或直接把 `platform.fetch` 作为默认
   fetch 传进生成的 client），让「平台请求」这条线是真的能走通的。
3. 给 client 定义加可选的 `dispose`，至少让业务能在这里撤掉拦截器、重置单例配置；
   同时把「HMR 沿用模块时，模块级配置不会随装配重建」写进 5.10 的 HMR 语义。

**决定（2026-11-28）**：采纳「强制经 ctx 使用 client」，请求出口统一到 `platform.fetch`：

1. client 模块是唯一 import 生成 SDK / 第三方 client 的地方，对外只导出绑定好本次实例的
   函数或对象（`fn({ client })`、闭包都行）；service 直接 import SDK 视为越界，用
   `no-restricted-imports` 落在 lint 上。
2. `create` 上下文补 `fetch`（等于 `ctx.platform.fetch`），生成 client 必须用它构造，
   不允许回落到 `globalThis.fetch`。
3. 全局配置（baseUrl、拦截器、凭据）只在 `create` 里按本次装配设置，需要撤销的用可选
   `dispose` 清掉；不允许模块级 once 标志——同一份定义允许重复装配。

2026-11-28 已落地第 2 条：client 的 `create` 上下文提供 `ctx.fetch`（内核装配时取自
`platform.fetch`），demo 的 `http` client 已改用 `ctx.fetch`。第 1 条的 lint 约束尚未接。

## C2 `uses` 混淆了顺序与消费

**现象**

notice 的 service 里 `uses: [noticeClient]` 是「因为要用它」写的，实际代码没有读
`ctx.clients.notice`；另一些 service 需要 `uses` 只是为了让某个依赖先 `init`（例如
bootstrap 先建会话）。两种意图写在同一处，读代码时分不清哪些依赖是真实消费、哪些只是
排序，删除一个未使用的 `uses` 也不会被类型或测试发现。

**原因**

`core/app.ts` 的 `prepareContext` 按 `definition.uses` 把同层模块 `pick()` 进 ctx，类型
上 `WebViewOf` 只描述「可以取到」，不要求「取过」。声明被消费与否既不在类型里，也不在
运行期检查里。

**建议**

1. 概念上拆开：`uses` 只表示消费依赖，另给 `after` / `ordering` 表示「只要先构造」的
   顺序依赖（从 notice 的用法看，这类需求真实存在）。
2. 短期成本最低的做法是在装配期加开发态检查：`prepareContext` 用 `Proxy` 包一层
   `ctx.clients` / `ctx.services`，装配完成后对「声明了但一次没读」的键告警。不改运行期
   行为，能立刻把死依赖清出来。
3. 如果暂时不拆 API，至少在文档里写一句「`uses` 是消费声明，只想要顺序请说明理由」，
   并在 demo 里给出正确示例。

**决定（2026-11-28）**：不拆 API，也不加运行期告警。`uses` 同时表示装配顺序与消费依赖是
刻意的简化：「只要先构造」本身就是一种依赖声明，多写一个名字换来可读的顺序，不算问题；
「声明了但没消费」最坏只是多一个顺序约束，不改变行为，不为此引入 `after` 或 Proxy 检查。

## C3 client 层在做展示，错误又只剩两种

**现象**

notice 的 `errorInterceptor` 在 4xx 且 `status` 命中「未初始化」时直接
`window.location.replace('/(locale)/setup')`，并且把 4xx / 5xx 折叠成
`UserError(status, undefined, message)` / `SystemError(...)`。三个问题：

- 跳转是展示层决策，写在 transport 适配器里；SSR 没有 `window`，这条分支直接失效，
  服务端只能输出错误页；
- 只认 JSON `{ status, message }`：204、HTML 错误页、网络中断、非 JSON 响应都落在
  `SystemError('UNKNOWN_ERROR', { cause })`，原始状态码和 body 丢失；
- 重定向目标由 client 自己拼 locale 前缀，绕过了路由内核（5.6 的 URL 契约）。

**原因**

文档 7 节的 `HttpError { status, code, body, request }` 是「transport 抛出结构化错误」的
正确形状，但试点没有走 `@taicode/common-web/http`（生成的 SDK 自带 fetch/拦截器），
于是错误归一的职责落到了业务拦截器上，而内核没有提供「错误出现之后由谁决定用户看到
什么」的落点。

**建议**

1. client 只负责「把响应变成结构化错误」：状态码、code、body、原始 request 都保留，
   不做重定向、不猜业务语义。
2. 展示策略上移：路由节点的 `error` / 内置兜底页已经能接住渲染期错误，但 service 里
   `await` 出来的错误目前只能每个页面自己 catch。可以在 `defineWeb` 增加应用级错误策略
   （或在 shell 里统一 `onError`），把「需要初始化 → 跳 setup」「会话过期 → 跳登录」
   这类跨页面规则集中一处，SSR 侧则由守卫读 `request` 决定。
3. 「4xx = UserError / 5xx = SystemError」是业务策略，建议放在 service 或错误策略里，
   而不是 transport；否则任何非 JSON 的 4xx 都会退化成 UNKNOWN_ERROR。

**决定（2026-11-28）**：采纳，且由 core 提供统一的 router 与错误落点：

1. client 只把响应转成结构化错误（status / code / body / request），不做重定向、不拼
   locale；SSR 侧由守卫读 `request` 决定。
2. `defineWeb` 增加应用级错误策略，上下文含内核 `router`、`services` 与 SSR 的
   `request`；「未初始化 → setup」「会话过期 → 登录」这类跨页面规则集中在策略里，经内核
   router 跳转，不再出现 `window.location`。
3. 「4xx = UserError / 5xx = SystemError」留在业务侧（service 或策略），不进 transport。

2026-11-30 已落地第 2 条的内核侧：`defineWeb({ onError })` 拿到 `source` / `router` /
`services` / `request`，返回 `navigate` / `toast` / `status` 动作由内核执行（见
`module-kernel.md` 8.5）；模块启动、ready、首屏 loader / 守卫与运行期未捕获的异步错误
走同一处。

2026-11-30 试点侧同步改造完成：`errorInterceptor` 只抛 `HttpError { status, code, body,
request }`（`clients/http-error.ts`），不再跳转、不拼 locale，也不再折叠 4xx / 5xx——
console 里已经没有 `UserError` / `SystemError` 的构造点；`app.ts` 新增 `onError`，
「未初始化 → setup」「401 / 令牌失效 → 登录」经内核 router 跳转，登录后带回原地址。
`window.location` 只剩登录 / 退出页在重定向回原页面时读取查询串，与错误处理无关。

## C4 没有异步查询原语

**现象**

notice 里同一套「异步资源 + 加载态」被手写了五套变体：

| service | 手写内容 |
| --- | --- |
| bootstrap | 10s TTL、`loaded`、并发去重 |
| account | 5 分钟 TTL、共享 inFlight、登录票据 |
| email-provider | `ensureLoaded` + inFlight + stats 单独拉取 |
| template | `Map<cacheKey, state>` + 按 key 的 inFlight |
| 7 个 record / list service | `loading` / `total` / 页码 / 筛选 / 刷新 |

每个 60–100 行，竞态处理各写各的：过期响应回写、重复请求合并、失败后状态复位、卸载后
`set`。这些代码和业务无关，但在 core 里没有任何落点——内核只承诺了
`subscribe` / `snapshot`（6.1），没有承诺「异步资源的状态机」。

**建议**

在内核（或 `common-web/services`）提供 `QueryStore` / `defineQuery`：

```ts
const providers = defineQuery({
  name: 'email-providers',
  uses: [noticeClient],
  key: (search: EmailProviderSearch) => search,
  fetch: (ctx, search, signal) => ctx.clients.notice...,
  staleTime: 30_000,
})
```

至少要覆盖：`ensure()` / `refresh()`、inFlight 合并、`staleTime`、
`{ data, loading, error, updatedAt }` 快照、`AbortSignal` 取消、`dispose` 释放。
列表类再叠一层分页 / 筛选（页码、`size`、`total`、切换时保留上一页数据），这是 notice
里重复度最高的部分。

现成状态库（TanStack Query 等）可以接，但内核只认 `subscribe` / `snapshot`（6.1），
需要一层适配；如果不做适配，至少把这套状态机作为可选 API 提供，别让每个应用自建。

**决定（2026-11-28）**：采纳「抽成工具给 service 复用」，不作为内核模块层能力。异步资源
状态机落在 `@taicode/common-web/services`（或 `utils`）的 `QueryStore` / `defineQuery`，
service 在自己的 `create` 里组合它；内核仍只承诺 `subscribe` / `snapshot`。分页 / 筛选在
同一工具上再叠一层，优先覆盖试点里重复度最高的列表场景。

## C5 SSR 有骨架，没有数据

**现象**

`renderWeb`（8.4）已经能按 URL 装配、跑守卫与 loader、输出 HTML 与 `head`，返回里没有
任何可交给客户端的状态。`useServiceState` 在没有显式 `getServerSnapshot` 时退回实例
快照（`core/use-service-state.ts:17`），所以服务端渲染出来的是 service 的初始态（通常是
loading / 空列表）。notice 现在全部是「service + useEffect」，注水后客户端会再取一次，
首屏数据等于没有。

**原因**

loader data 与 service 快照都没有脱水通道：`renderWeb` 返回 `{ html, head, startupErrors }`，
`mountWebApp` 也不接受任何初始状态。文档 8.4 的「尚未实现」里提过客户端注水，但没定义
契约长什么样，业务无法提前按它组织 service。

**建议**

1. 定义 `dehydrated`：`renderWeb` 返回可选的服务端快照（只收集明确声明可脱水的 service，
   例如 `defineService({ hydrate: true })` 或一个 `dehydrate: (service) => unknown`），
   随 HTML 一起序列化。
2. `mountWebApp(app, { container, env, dehydrated })` 在首次提交前把快照灌回 service，
   `useServiceState` 的 `getServerSnapshot` 与客户端初始快照对齐，避免注水不匹配。
3. loader data 若要复用，需要按「路由身份 + params + search」给缓存键；短期可以只做
   service，loader 仍由客户端重跑，但要把这个取舍写进文档。

**决定（2026-11-28）**：不作为缺口，本轮不推进。支持 SSR 指的是内核能按 URL 装配、跑
守卫与 loader、输出 HTML 与 head（`module-kernel.md` 8.4），不等于必须现在接入脱水 /
注水；`renderWeb` 与 `mountWebApp` 的现有契约保留，首屏数据仍由客户端再取一次。等出现
真实 SSR 首屏需求时再定义 `dehydrated` 契约。

## C6 `env` 只有 store / client 能读

**现象**

`core/layers.ts:32` 的 service 层输入是 `['toaster', 'platform']`，没有 `env`。notice 的
service 目前不需要 env（外部地址都在 client 配置里），但只要 service 想读 feature flag、
默认页大小一类的配置，就只能绕：声明一个只返回 env 的假 client，或者把配置塞进 client
构造参数再手工传下去。页面侧反而有 `useCore().env`，不一致。

**原因**

`env` 被定义成「模块能读到的宿主配置」，并用来推导 `defineWeb` 的 `Env` 泛型；参与推导
的只有 store / client（`core/app.ts:138-146`），service 层没有跟着放开。

**建议**

把 `env` 加进 service 的 `inputs`，并允许 `defineService` 声明 `Env` 泛型（与
`defineClient` 一致），`WebAppEnv` 的合并规则不变。env 是不可变配置，不是宿主能力，
给 service 读不会削弱分层；如果担心 service 直接读 env 会形成隐式依赖，可以在文档里
约定「service 只在构造函数里读一次，之后用注入值」。

**决定（2026-11-28）**：采纳。`env` 加进 service 的 `inputs`；`defineService` 增加 `Env`
泛型（与 `defineClient` 对齐），`WebAppEnv` 合并 store / client / service 三层。约定
service 只在 `create` 里读一次 env，之后用注入值。已落地：`WebServiceModule` /
`ServiceContextFor` / `defineService` 带 `Env` 泛型，`DefinitionEnv` 合并三层。

## C7 store 层在真实项目里空转

**现象**

notice 没有声明任何 `stores`：会话 cookie 由 `platform.storage.cookie` 直接读写，草稿、
语言这类持久化要么走内核的 theme / i18n，要么在 service 里直接用 `platform.storage`。
store 层（8.5「store 层」）目前只是概念完整，没有真实负载。

**原因**

`platform.storage` 在 client / service 的 ctx 里都直接可见（`layers.ts:31-32`），store
只是它的一层包装；当只有一处读写时，先写 `defineStore` 再在 `uses` 里接进来是纯开销。

**建议**

二选一，别保持中间态：

- 保留 store：把 `platform.storage` 从 service 的 ctx 里拿掉（只经 store 暴露），让
  store 成为唯一的持久化入口，职责才成立；
- 或者承认 store 是「需要共享、需要前缀 / TTL / 命名规范时才用」的可选层，在文档里
  写清直接使用 `platform.storage` 的边界，别让每个简单的读取都长出一个模块。

**决定（2026-11-28）**：采纳第二种。store 保持可选：只有一处读写的持久化直接用
`platform.storage`；需要跨页面共享、前缀 / TTL / 命名规范时才封装成 store。
`platform.storage` 不从 service 的 ctx 移除。

## C8 跨层同名

**现象**

notice 里同时存在 `clients.account`（client 层）与 `services.account`（service 层）。
`pick()`（`core/app.ts:533`）按层和 `module.name` 取值，类型上不会错，但
`create: ({ clients }) => new AccountService(clients.account)` 读起来像在 service 里拿
service，Review 时需要反复确认层。

**原因**

模块名在层内唯一，跨层不唯一；内核刻意没有加前缀，类型系统靠 `WebViewOf<Uses, 'client'>`
区分。语义没问题，可读性靠约定。

**建议**

把约定写进文档并配 lint：client 模块名统一带 `Client` 后缀（`accountClient` /
`noticeClient`，模块 `name` 与导出名一致），service 用领域名。试点已经按这个约定落地，
只差 `module-kernel.md` 里补一句。

**决定（2026-11-28）**：不采纳后缀约定。`ctx.clients.account` / `ctx.services.account`
的层名已经表达了职责，再给模块名加 `Client` 后缀是重复信息；跨层同名保留现状，只在
`module-kernel.md` 6.6 补一句「模块名在层内唯一，跨层可同名」。

## C9 产品化缺口

- **`t(key, fallback)` 没有 key 校验**：英文 JSON 是类型来源（8.5 i18n），但运行时
  `t` 只做「当前语言 → fallbackLocale → 兜底文案」，拼错的 key 永远静默显示兜底文案，
  翻译文件里多出来的 key 也没有人消费。建议开发态在语言包已加载时校验 key 是否出现在
  默认语言表里（或提供脚本抽取 `t()` 调用与语言包做 diff）。
- **模块失败只有日志**：`create` / `init` / `ready` / `dispose` 的失败会进 `logger` 与
  `handle.readyErrors`，但没有应用级策略——宿主不知道该提示降级、重试还是整页报错。
  建议给一个可配置的失败回调（应用级），或至少把「ready 失败 = 功能降级」的推荐做法
  写进 8.3。
- **`toaster` 悬空**：`toaster` 作为内核注入的输入给了 client / service（8.5），但 notice
  一处都没用；而「service 里弹 toast」和 6.4「页面只消费 service、UI 状态归页面」的
  边界是冲突的。建议在文档里明确：service 只返回结果 / 抛结构错误，提示由页面或应用级
  错误策略决定；如果确定这条边界，就把 `toaster` 从模块 ctx 里去掉，只留给组件。
- **service 错误 → 用户看到什么**：路由内核有节点 `error` 与内置兜底页（8.5），但
  service 里 `await` 出的错误目前每个页面自己 catch、自己决定 toast / 空态 / 重试。
  这是 C3 / C4 的同一个问题的展示面，建议在错误策略落地时一起收口。

**决定（2026-11-28）**：采纳，三件事都收到 core：

1. 应用级错误策略与 C3 合流：模块 `create` / `init` / `ready` 的失败、service / loader /
   事件回调里的异步错误，统一交给策略决定 toast、跳转、错误页或降级，页面不再各自 catch。
2. `t()` 的 key 校验放开发态：语言包加载后，不在默认语言表里的 key 告警；生产静默。
3. `toaster` 保留为共享输入，但错误提示只从策略出：service 只返回结果或抛结构化错误，
   不各自弹错误 toast；成功提示仍可在页面或策略里给。

---

## 按设计工作得好的部分

- **组合根与模块图**：`defineWeb` 一处声明 store / client / service / guard / route /
  shell；依赖闭包自动合并 `uses`（含守卫的 `uses`），未登记模块在装配期报错，试点拆分
  client 时没有出现「接了但没登记」的漏网。
- **`uses` 的分层类型**：每层能取到什么由 `WebViewOf` 约束（client 拿不到 `services`，
  service 拿不到 `routers`），写错层在编译期就挡住。
- **HMR 身份复用**：改叶子 / service 文件时实例按模块身份沿用，`previous` handle 转交
  所有权；试点里改一个 service 不需要整页刷新。
- **`StatefulService` 契约**：`subscribe` / `snapshot` / `follow` / 自动 `dispose` 这套
  最小契约足够表达 notice 的所有 service，组件侧只有 `useServiceState` 一个入口。
- **类型化路由与守卫骨架**：`defineRoute` 的 path / search / loader 泛型、`meta` 到
  守卫的链路、`renderWeb` 的 SSR 首屏，都是「写完即生效」的，试点没有为它们写适配层。

## 内核尚未覆盖、每个应用都要重写的能力

按试点里重复度排序：

1. 列表 / 分页 / 筛选查询（C4）——每个列表页 60–100 行；
2. 会话与权限的跨层统一（notice 的 `account` + `guards`，见 10.3）——目前靠守卫 +
   service 手工拼；
3. 错误呈现策略（C3 / C9）——transport、service、页面各管一段；
4. 异步加载态与竞态（C4）——同一个状态机写了五遍。

这四项都属于「业务逻辑之外、每个应用必须做」的横切能力，符合第 3 节「常规能力清单」
的收录标准；下一轮按 C4 → C1 → C3/C9 的顺序推进，前两项直接减少业务代码量，后两项
决定试点能否放心上生产。

明确不做的：C2（拆 `uses`）、C5（SSR 脱水 / 注水）、C7（强制 store）、C8（模块名后缀），
理由见各条决定；其中 C5 的现有 SSR 骨架保留，只是不把它当成本轮的缺口。