# 前端设计规范

## 技术边界

当前代码库常使用 React、TypeScript、Vite、TanStack Router、Tailwind CSS 和 i18next，但规则不依赖这些具体框架。实际版本、状态方案和路由能力以目标 web 的 `package.json`、配置与最近邻实现为准。

## 页面与路由

- 先读取现有路由树、布局和页面邻近实现，再新增页面或 route guard。
- 页面放在 `pages`，应用壳、导航和认证放在 `base`，跨页面状态放在明确的 service。
- 用户态和管理态必须使用两棵路由树：`/manage/*` 只放管理页面并使用 `ManageLayout`；
  `/` 下的用户页面使用 `WorkspaceLayout`，公开站点与认证入口使用应用自带的轻量壳。
  不得用角色判断把两种页面混在同一命名空间。
- 浏览器路径只表达稳定的页面和功能分类。业务实体主键、运行 ID、版本、筛选、分页和视图
  模式进入 typed route search，禁止新增 `/users/:id`、`/manage/projects/:projectId`
  这类把未知值放在直达路径上的路由；详情功能使用静态子路径加具名 query，例如
  `/manage/users/detail?userId=...`。
- path 参数仅保留 locale、公开稳定 slug 等全局 URL 结构。参数名必须写全语义，禁止
  `id`、`uid` 之类的泛化缩写。`defineRoute` 的 `search: defineSearch({...})` 是该页
  query 的唯一契约，链接使用 `<Link search>` / `useNavigate({ search })`，不手拼查询串。
- 面包屑严格按声明的路由 tree 自动生成：每个声明了 `title` 的节点都按层级出现，
  外壳不按 kind 过滤、不按路径去重。动态实体文案用 `title: ({ data }) => ...` 读取
  本节点 loader 的结果；页面说明放在 `head.description`。不存在
  `BreadcrumbOverride` / `BreadcrumbProvider`，普通页面也不得再手写页面级面包屑。
- 页面展示权限与后端权限不是两套独立事实；优先从后端返回的权限能力生成 UI 可见性，路由守卫和按钮级检查保持同一权限契约。
- 需要隐藏的页面不能只靠前端隐藏，后端必须继续执行授权校验。

完整的模块内核、URL、路由树和验收规则见 [`architecture.md`](./architecture.md)。

## API 集成

后端 Schema/router 变化后，按 [`api-contract.md`](./api-contract.md) 重新生成 client。不要手工编辑带有 auto-generated 标记的 `clients/**/*.gen.ts`。

## UI 与状态

优先复用 common-web、目标项目已有组件和样式 token。加载、空数据、错误、禁用和移动端布局状态应完整处理；表格、分页、表单和弹窗先寻找项目内已有模式。缺基础组件时先补 common，不在业务仓复制第二套设计系统。

国际化文本进入现有 locale 目录，不在组件中散落仅中文或仅英文的用户可见文案。

公共组件自带按语言分组的 `messages` 和当前语言绑定，只向应用借 locale；业务使用公共组件时不再逐处传文案，也不把公共词条合并进全局语言包。

- 使用语义化颜色和项目 token，不用硬编码颜色复制状态含义；同一状态在 badge、提示和图表中保持一致语义。
- 字号只使用 `text-ui-*`，控件高度使用 `--control-*` 或组件 `size`；禁止魔法 px、随意 `h-*`、负 margin 或上下 padding 伪造尺寸。
- 页面最多画布、卡片、灰面三层表面。独立可点击模块才使用 `SurfaceCard` / `DataTable` / `ChartCard`，不在卡片里再嵌同权重卡片，也不为每个数字单独建卡。
- 图标按钮提供可访问名称，只有图标不足以表达动作时增加可见文本；表单错误关联字段，弹窗管理初始焦点和关闭后的焦点恢复。
- 表格和操作区必须在窄屏下可用。行内操作按钮避免触发行点击，危险操作与普通操作分隔并明确影响范围。
- 表格多选使用 `DataTable.selection` / `DataTableSelection`，由业务持有 `selectedKeys`；
  表头全选只作用于当前筛选后的可选行，批量动作放 `DataTable.toolbar`，不要在页面里手写
  首列复选框或选择逻辑。
- 复用应用壳、页面容器和导航布局，子页面不重复嵌套顶层 layout。复杂 JSX 优先拆成语义化子组件或 render helper，禁止嵌套三元表达式掩盖状态分支；不以固定行数作为唯一拆分标准。

### 实战编码约束

#### 组件与函数设计

- 永远不要在函数签名上对 props 进行无意义解构；把 `props` 保留为稳定对象可降低重构成本，也更利于可选值和默认值管理。
- 如果页面逻辑复杂，优先拆成 `renderHeader()`、`renderTable()`、`renderEmptyState()` 等显式方法，而不是在一个巨型 `return` 中塞入大量条件分支。
- 不要把表格操作按钮放在会触发行点击的元素中；危险动作必须显式隔离、分层和确认。
- 组件尽量以语义化子组件、render helper 和 hook 组织，而不是写成“长函数 + 许多条件判断”的单体组件。

#### 状态管理与交互

```ts
const [search, setSearch] = useState('')
const filters = useMemo(() => ({ keyword: search }), [search])

const result = await catchIt(service.refresh(filters))
if (result.isError()) {
  // 仅在组件层处理 toast / error handling
}
```

- service 层只负责请求编排、状态更新和错误抛出，不直接调用 Toast / Dialog。
- UI 层根据交互场景决定展示成功提示、错误提示、重试入口或字段纠正。
- 提交按钮必须在请求期间防重复提交；危险操作需要确认和清晰影响范围。
- URL 中的搜索、分页、筛选条件应尽量可分享和可恢复，避免只存在本地 state。

#### 样式与可访问性

- 使用语义化 token，不要硬编码颜色来代表状态，例如 success、warning、danger 必须来自项目设计系统 token。
- 图标按钮必须提供 `aria-label` 或可见文本；表单错误要关联字段，弹窗要接管焦点和关闭后恢复焦点。
- 表格、表单和操作区必须保证窄屏和键盘操作可用；移动端优先时要重新设计操作列。
- 复杂页面优先遵循项目已有 layout（`WorkspaceLayout` / `ManageLayout` /
  `LandingLayout` / `SignLayout`），避免重复堆叠顶层结构。用户
  工作台的独立模块用 `SurfaceCard` 组织；外壳和页面分区不得再画第二层卡片边框。

#### `catchIt`、Service 与 Toaster 的边界

```ts
// Service 层
export class UserService {
  async refreshUsers() {
    const result = await catchIt(api.listUsers())
    if (result.isError()) throw result.error
    return result.value
  }
}

// Component 层
try {
  await userService.refreshUsers()
  toaster.success('用户列表已刷新')
} catch (error) {
  toaster.error(getErrorMessage(error))
}
```

- `catchIt` 用于捕获异步错误，保留结构化错误对象。
- Service 层只抛 error，不强行调用 toast。
- 跨页面异步错误的默认展示与少量例外由 `defineApp({ config: { errors } })` 的 `ErrorCatalog` / `ErrorPolicy` 统一声明；policy 只同步返回一个决定，由内核执行 toast、导航或 SSR 状态码，其他反馈由组件按交互上下文处理。

## 页面实施流程

新增页面或复杂交互时，先写清楚状态模型，再组织组件：

```text
route input -> query/cache state -> view model -> UI state -> user action -> mutation -> invalidation/navigation
```

1. 确认 URL 参数、搜索条件、分页和筛选是否应可分享、可刷新恢复；应进入 typed route search 的状态不要只放本地 state。
2. 跨页面业务状态和请求缓存进入 `defineApp` 注册的全局 service；页面只用 React state 管理弹窗、选中项、展开状态和表单草稿等纯 UI 状态，不创建页面级 service 或模块级单例。
3. 为加载、空数据、错误、无权限、过期数据、提交中、成功和失败后的可恢复状态分别设计 UI。
4. mutation 成功后按契约失效或更新相关查询缓存；不要用整页刷新掩盖缓存关系不清。
5. 处理返回页面、重复提交、浏览器前进后退、网络重试和组件卸载期间的异步结果。

## 权限展示

权限判断分为路由访问、页面区域、操作按钮和字段展示四个层级。每层都应使用同一能力命名和后端事实：

- 未认证应进入统一登录/恢复流程，而不是把接口 401 当成普通空列表。
- 无权限页面应有明确的拒绝状态；按钮隐藏只用于减少不可用操作，不能承担安全职责。
- 资源级权限需要在加载完成后再次判断，不能只用用户角色在应用启动时计算一次。
- 权限、租户或用户切换后清理旧缓存，避免短暂显示前一个范围的数据。
- 管理后台入口使用 auth 的 `hasManagePermission`，由
  `HeaderUserMenu` / `ManageSidebarUserMenu` 内部组装；不要手写 anyOf 白名单或自定义
  icon / label / href。

## 认证状态与路由守卫

- 认证状态至少区分未初始化、加载中、已认证、未认证和检查失败；初始化完成前不能把用户重定向为未登录，也不能短暂渲染受保护内容。
- 跨页面认证与权限事实由统一 service/store 持有，组件消费派生能力，不在多个页面重复解析 token 或角色。退出登录、身份或租户切换时清理账户、权限和用户范围缓存。
- 路由访问规则使用声明式 policy 映射路由与所需能力，避免在 guard 中堆叠路径字符串和分支。资源级权限仍需在资源加载后校验。
- 导航期间的认证/权限请求使用有限 TTL 缓存并做 in-flight 去重；并发导航共享同一检查结果，旧请求不能覆盖新的身份状态。权限变化、登出和服务端拒绝会主动失效缓存。
- guard 失败要区分未认证、无权限、网络失败和未知错误，分别进入登录恢复、拒绝页或可重试错误状态，不能一律跳转首页。

## 表单与交互

- 客户端校验用于即时反馈，服务端 schema 是最终事实；两边规则不一致时优先展示服务端稳定错误 code 的本地化文案。
- 提交按钮在请求期间必须防重复提交，并在失败后保留可修正输入；危险操作需要确认和清晰的影响范围。
- 乐观更新只用于可回滚且冲突可识别的状态；资金、权限、删除和不可逆动作默认等待服务端确认。
- 长列表使用稳定 key、明确分页/虚拟化边界和可访问的加载反馈；不要在渲染中隐式触发无限请求。
- 初始化 / 配置页使用 `features/setup` 的 `SetupTemplate`、`SetupField` 与 `useSetupCheck`，按
  业务自己的静态 JSX 渲染字段；common 不提供整页页面组件，也不由服务端下发字段 schema。
  检查通过后改字段会回到 `stale`，提交闸门依赖服务端 `canSubmit` 和规范化指纹。

## UI 反馈边界

- Service 负责请求编排、状态和错误传播，不直接调用 Toast、操作弹窗或导航；Component 根据交互上下文决定成功提示、静默失败、重试、字段错误或跳转。
- 创建、更新、删除、复制和用户主动刷新等可感知动作可以显示成功反馈；首次加载、自动刷新、筛选、分页和 guard 检查默认保持安静。
- 不用无意义的 `try/catch` 捕获后原样记录并重新抛出。需要错误转换、资源清理、可恢复降级或表单字段映射时可以局部捕获，并保留原始 cause。
- 请求失败后恢复提交状态并保留用户输入；全局错误兜底不能与组件级错误处理重复弹出相同提示。

## 前端完成标准

- 主要路由、权限层级、数据状态和错误状态均有可验证行为。
- 生成 client 没有手工修改，视图模型与 API 类型之间的转换是显式的。
- 用户可见文本可翻译，键名稳定，复数、日期、金额和时区按统一格式化能力处理。
- 键盘操作、焦点移动、表单错误关联和窄屏布局经过检查。
- 至少完成相关单测或组件测试、typecheck/build 和关键路径浏览器 smoke test。
