# Web Core

`core` 与 `server/source/core` 采用同一套划分：

- `design/`：框架声明、组合规则与启动装配，不提供具体业务能力。
- `builtin/`：common 开箱提供的能力实现，例如 auth、i18n、theme、platform、state。
- `index.ts`：唯一公开出口，逐项列出 `@taicode/common-web/core` 的契约。

```text
core/
  design/
    app/
      define.ts        应用与 shell 声明
      auth.ts          应用级 auth 配置与权限守卫
      boot/
        graph.ts       模块闭包、组合根与 ctx 准备
        root.ts        内置 router / app 根模块
        assemble.ts    create / init / ready / dispose 调度
      mount.tsx        浏览器挂载入口
      render.ts        SSR / SSG 入口
    unit/
      define.ts        store / client / service 单元定义
      layers.ts        分层策略
    router/
      route.ts         路由树声明与规划
      search.ts        查询参数 schema
      guard.ts         应用级守卫
      url.ts           URL 纯函数
      define.ts        router / core / shell 契约
      runtime/
        context.tsx    React core context 与 hooks
        compile.tsx    路由树编译、loader 与守卫执行
        router.tsx     TanStack 引擎装配与文档同步
        navigation.tsx Link / useNavigate
        error-boundary.tsx
  builtin/
    auth/ errors/ i18n/ logger/ platform/ state/ theme/ toast/
  index.ts
```

测试与对应模块同目录。业务只从 `@taicode/common-web/core` 导入，不直接依赖内部文件。

## Auth 域

`builtin/auth` 是登录态、当前用户、票据登录流程和接口权限的唯一实现：

- `AuthService` 同时持有用户/权限快照与可选 `SigninService`，统一处理缓存、并发加载、
  刷新、登出重置和登录成功后的快照更新。
- `defineWeb({ auth })` 把同一个实例预加载后注入 core context；
  `useAuth()`、`usePermissions()`、`PermissionGuard`、路由守卫和侧栏菜单
  都消费这个实例。
- 权限表达式统一为 `WebAccess`：`'public'`、`'authenticated'`、`service:operationId`、
  数组（AND）或 `{ anyOf }`（OR）。路由用一等字段 `access` 声明，链上按 AND 叠加。
- `auth.authorize(access)` 统一返回 `allowed` / `unauthenticated` / `denied`。配置了
  `onUnauthenticated` / `onDenied` 就按业务去向跳转；省略时由内核在命中位置渲染内置
  的「需要登录」/「无权限」页（保留外壳、不执行被拦截页面的 loader）。
- 内置「需要登录」页在配置了 `auth.signin` 时自动拉起票据登录（`auth.autoSignin`
  默认开启，可关闭），登录成功后自动重试被拦截的路由；用户取消后不会反复弹出，
  可点页面上的「立即登录」重试。
- `PermissionGuard` 负责页面内的权限边界：默认隐藏，`mode="disable"` 改为禁用子元素；
  侧栏菜单按条目的 `access` 自动隐藏。路由、菜单、组件共用同一个 auth service。
- `hasManagePermission` 是「是否展示管理后台入口」的唯一能力：`AuthService` 默认按权限
  快照判定（存在任意一个 `Allow` 且 `operationId` 含独立 `Any` 段的操作即为真，不区分
  service、不需要配置），业务只在需要补充非 `Any` 入口时覆盖。`HeaderUserMenu` 与
  `ManageSidebarUserMenu` 内部组装管理入口与 `useManageEntryVisible`，命中后
  在退出登录之前渲染固定文案与 `/manage` 跳转；入口不接受 icon / label / href 等配置。

```ts
import {
  AuthService,
  PermissionGuard,
  useAuth,
  usePermissions,
} from '@taicode/common-web/core'
```
