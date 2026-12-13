# Web 路由架构

本文件是 Web 应用的 URL 信息架构契约，优先级高于业务仓库中的历史路径。路由能力由
`@taicode/common-web` 提供；页面结构、品牌和业务菜单由应用组装，但不能重新发明 URL
语义。

## 一、两条路由树

同一个 Web 应用必须把用户态和管理态放在两棵清晰的路由树中：

| 范围 | 路径 | 页面壳 | 说明 |
| --- | --- | --- | --- |
| 用户态 | `/` 及其子路径 | `WorkspaceLayout` | 登录后的用户工作区、活动、项目、个人资源 |
| 管理态 | `/manage` 及其子路径 | `ManageLayout` | 组织、成员、权限、配置、审计等管理能力 |

规则：

- `/manage/*` 是保留前缀，只放管理端页面；用户侧页面不得挂在它下面。
- `/manage` 的发现入口由 `auth.hasManagePermission` 判定，并由共享的
  `HeaderUserMenu` / `ManageSidebarUserMenu` 在内部组装渲染；业务菜单不自行拼权限白名单，
  也不复制入口文案、图标或目标地址。
- 管理页面不得散落在 `/users`、`/settings` 等用户命名空间中，也不得只靠前端权限把
  两个页面的身份混在一起。
- 未登录的公开站点与认证入口不套用业务布局，使用应用自带的轻量页面壳或登录布局；
  不能把公开站点的浮层导航直接拉伸成用户工作区。
- 每个路由只对应一个壳。不要在一个页面里再嵌一层 `ManageLayout` 或
  `WorkspaceLayout`。
- `WorkspaceLayout` 的用户中心一级导航放在全宽横向导航带；账号设置等页面自己的
  二级导航留在内容画布内，不能升级成应用级侧栏，也不能复制成第二套路由树。
- 面包屑由 `WorkspaceLayout` / `ManageLayout` 统一渲染，严格按声明的路由 tree 逐级
  展开。页面只通过节点的 `title` 声明层级身份；实体名来自接口数据时，用 `title`
  函数读取该节点 `loader` 的 `data`，不存在额外的覆盖层。

### 用户中心的信息架构

用户中心一级导航只表达稳定的大类，不把同一业务域的功能拆成多个并列 tab。当前固定为：

| 一级入口 | 路径 | 内容 |
| --- | --- | --- |
| 账号 | `/account` | 概览、账号安全、偏好、API Key、API Secret、推广邀请 |
| 组织 | `/organizations` | 组织列表与组织详情 |

账号相关功能的 canonical 路径：

```text
/account                 账号概览
/account/security        账号安全
/account/preferences     偏好设置
/account/api-keys        API Key
/account/api-secrets     API Secret
/account/invitations     推广邀请
```

规则：

- 概览不是独立一级 tab，而是账号域的默认菜单；访问 `/` 时重定向到 `/account`。
- API Key、API Secret、推广邀请等功能虽然拥有独立页面，但仍属于账号域，不再占用一级导航。
- 组织是另一个稳定资源域，保持 `/organizations/*`；不要把组织列表塞回账号菜单。
- 账号二级菜单在内容画布内部渲染，一级导航只显示「账号 / 组织」。
- 旧地址 `/developer`、`/invitation`、`/user/*` 只用于一次性兼容重定向，禁止继续
  作为新链接的 canonical 地址。

典型装配：

```tsx
defineRoute({
  path: '/',
  title: '蓄能',
  component: WorkspaceRoute, // 渲染 WorkspaceLayout，并把 children 放进内容区
  children: [
    defineRoute({ path: 'activity', title: '活动', component: ActivityPage }),
    defineRoute({ path: 'projects', title: '项目', component: ProjectsPage }),
  ],
})

defineRoute({
  path: '/manage',
  title: '管理',
  component: ManageRoute, // 渲染 ManageLayout
  access: 'authenticated',
  children: [
    defineRoute({ path: 'users', title: '用户', component: UsersPage }),
    defineRoute({ path: 'settings/roles', title: '角色', component: RolesPage }),
  ],
})
```

## 二、URL 只表达可发现的信息架构

浏览器 URL 不是服务端接口路径的机械复制。服务端接口中的 `:organizationId` /
`:eventId` 是协议坐标；浏览器 URL 首先要让页面、功能和大类可被人搜索、分享、缓存与
建立 canonical 链接。

### 静态路径

路径段只表达稳定的页面或资源分类：

```text
/activity
/projects
/projects/archive
/manage/users
/manage/users/detail
/manage/settings/roles
```

路径中禁止直接放不可预知的对象主键，例如：

```text
/users/42
/manage/users/42
/projects/proj_xxx/activity
/manage/runs/run_xxx
```

这些地址会让列表、详情和功能入口在搜索与站点地图里表现为无数个未知路径。实体身份
应进入 typed search：

```text
/manage/users/detail?userId=42
/projects/detail?projectId=proj_xxx
/manage/runs/detail?runId=run_xxx
```

`/detail` 这类静态子路径表达“这是详情功能”；query 只补充“哪一个实体”。如果列表与
详情确实共用同一页面并在 query 变化时切换视图，也可以使用
`/manage/users?userId=42`，但同一功能只能保留一种 canonical 形式，不得同时维护
`/manage/users/42` 和 query 版本。

### 允许的路径参数

只有不属于业务实体、且属于全局 URL 结构的参数可以留在 path：

- locale：`/:locale?/manage/users`
- 通配段：只在确实需要代理任意静态文件或已知路由树时使用
- 已经稳定公开、可读、可作为 SEO 标识的 slug

即使能力上支持 `:id`，新业务也不得把它当作实体 ID 的默认方案。参数名必须写全语义，
禁止 `id`、`rid`、`uid` 这类脱离上下文的缩写。

### Query 字段

- 每个页面用 `defineSearch` 声明自己消费的 query；业务组件只读 props 的 `search` /
  `updateSearch`。
- 字段名使用完整语义：`userId`、`projectId`、`runId`、`organizationId`，不用 `id`。
- query 里的实体 ID 是该页面的正式输入，不是列表筛选的偶然附加项；需要详情时要在
  search schema 中声明为必填。
- 页面筛选、分页、排序、视图模式同样进入 route search，不另建一套本地权威状态。
- 链接和程序化导航使用 `<Link search>` / `useNavigate({ search })`；不手拼
  `?userId=...` 字符串。

### 详情页内部导航

实体详情页的二级导航（侧栏、移动端下拉、子页面 tab）必须把当前路由的 typed
`search` 透传给每个子页面链接：

```tsx
<LocaleLink
  to={`/manage/users/detail/${item.path}`}
  search={search}
/>
```

- 详情页的实体 ID 是页面输入，不是“从列表进入时才顺便带着”的上下文。切换
  “基本信息 / 权限管理 / 权限日志”等子页面时，`userId`、`organizationId`
  必须继续存在，否则目标页面无法加载实体，刷新和直达链接也会失效。
- 不使用 `to={`${base}/${item.path}?userId=${search.userId}`}` 这类手拼 URL；
  由路由链接序列化 search，由目标路由 schema 决定保留哪些字段。
- 面包屑的每一级链接使用该节点自己声明的 `search` 解析结果，不手拼 query；没有声明
  对应字段的祖先不会被动接收子页面参数。
- 新增详情子页面时，验收必须覆盖：从其他 tab 切过去、刷新当前 tab、直接打开
  当前 tab 三种路径，三种情况下实体和筛选都不得丢失。

示例：

```tsx
const userDetailSearch = defineSearch({
  userId: searchField.string({ trim: true }),
})

defineRoute({
  path: '/manage/users/detail',
  search: userDetailSearch,
  loader: {
    uses: [user],
    load: ({ search, services }) => services.user.loadUser(search.userId),
  },
  // 运行时 data 是本节点 loader 的返回值
  title: ({ data }) => data?.nickname ?? data?.username ?? '用户详情',
  component: UserDetailPage,
})
```

节点声明了 `search` 且挂了 `loader` 时，内核会把该 schema 解析后的结果作为 loader 依赖：
同一路径上 `userId` 等输入变化会重新执行 loader，无关字段变化不会重复取数。loader
应直接返回本次加载的数据；不要先写共享 service 状态、再在 loader 里回读该状态，否则
快速导航时容易把上一页的数据带进当前面包屑。共享 service 仍可保留最后一次结果供页面
订阅，但状态提交必须保证后发请求优先。

列表页若需要承接返回链接，可声明自己的可选实体字段或筛选 schema；面包屑只会把该
列表页 schema 认识的字段带回去。

## 三、面包屑严格等于路由 tree

- 面包屑完全由声明的路由 tree 推导：每个声明了 `title` 的节点都按 tree 顺序出现，
  包括同一路径上的分组、布局与 index 页面；没有 `title` 的节点（例如 locale 根）
  自然跳过。
- `title` 字符串用于静态标题；需要实体名时用 `title: ({ data }) => ...` 读取本节点
  `loader` 的结果。不要另建面包屑回调、覆盖上下文或虚拟层级。
- 字符串 `title` 表示固定层级名称；函数 `title` 的运行期结果按动态变量渲染成轻量
  token，让实体名与固定路由名称在视觉上可区分。这个标记只由节点声明形态决定。
- 静态层级渲染为可点击的路由链接，目标就是该节点的 `path`；当前页保留
  `aria-current="page"`。动态实体 token 只表达“当前是哪条记录”，不指向一个会再次
  重定向的布局地址，因此不作为链接渲染。
- 页面说明来自路由 `head.description`，由面包屑把当前页标题渲染成说明入口；不要在
  页面里为面包屑单独设置描述。
- 面包屑不读菜单、不做 kind 过滤、不按路径去重。层级不一致时，先修正路由 tree 的
  声明，而不是在外壳里打补丁。

## 四、页面与搜索验收

新增页面时必须检查：

1. 用户页面在 `/` 下，管理页面在 `/manage` 下，并使用对应壳。
2. 路径中没有业务实体主键；详情页有稳定的静态路径，实体 ID 在 typed search 中。
3. query 字段是完整语义名，schema 在 route 声明，未知字段会被目标 schema 丢弃。
4. title、head（含 description）、详情页二级导航和列表返回链接在 query 变化时仍然正确。
5. 页面可被直接打开、刷新、分享、前进后退恢复，并能在导航与命令面板中被检索。
6. 如果兼容旧 URL，只做一次明确的重定向；不要在路由树里长期保留两套等价地址。
   重定向组件必须绑定“仍在源地址”这一条件：目标地址生效后，旧组件可能以新路径
   重渲染一次，不能再落入兜底跳转把目标覆盖掉。
