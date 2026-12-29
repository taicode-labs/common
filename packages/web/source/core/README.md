# Web Core

`core` 与 `server/source/core` 采用同一套划分：

- `design/`：框架声明、组合规则与启动装配，不提供具体业务能力。
- `builtin/`：common 开箱提供的能力实现，例如 auth、i18n、theme、platform、state。
- `index.ts`：唯一公开出口，逐项列出 `@taicode/common-web/core` 的契约。

```text
core/
  design/
    app/
      define.ts        modules / runtime 声明
      auth.ts          auth 配置契约与权限守卫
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
      define.ts        router / core 契约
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

- `DefaultAuthService` 同时持有用户/权限快照与可选 `DefaultSigninService`，统一处理缓存、并发加载、
  刷新、登出重置和登录成功后的快照更新。
- `defineApp({ modules: { auth } })` 直接声明 `uses` / `create` / `init` / `dispose`；内核只在内部
  编译成隐藏 service，自动预加载后注入 core context；
  `useAuth()`、`usePermissions()`、`PermissionGuard`、路由守卫和侧栏菜单
  都消费这个实例。
- 权限表达式统一为 `Access`：`'public'`、`'authenticated'`、`service:operationId`、
  数组（AND）或 `{ anyOf }`（OR）。路由用一等字段 `access` 声明，链上按 AND 叠加。
- `auth.authorize(access)` 统一返回 `allowed` / `unauthenticated` / `denied`。
  `modules.auth` 配置了 `onUnauthenticated` / `onDenied` 就按业务去向跳转；省略时由
  内核在命中位置渲染内置
  的「需要登录」/「无权限」页（保留布局、不执行被拦截页面的 loader）。
- 内置「需要登录」页在配置了 `auth.signin` 时自动拉起票据登录（`modules.auth` 的
  `autoSignin` 默认开启，可关闭），登录成功后自动重试被拦截的路由；用户取消后不会反复弹出，
  可点页面上的「立即登录」重试。
- `PermissionGuard` 负责页面内的权限边界：默认隐藏，`mode="disable"` 改为禁用子元素；
  侧栏菜单按条目的 `access` 自动隐藏。路由、菜单、组件共用同一个 auth service。
- `hasManagePermission` 是「是否展示管理后台入口」的唯一能力：`DefaultAuthService` 默认按权限
  快照判定（存在任意一个 `Allow` 且 `operationId` 含独立 `Any` 段的操作即为真，不区分
  service、不需要配置），业务只在需要补充非 `Any` 入口时覆盖。`UserMenu` 内部组装
  管理入口与 `useManageEntryVisible`，命中后
  在退出登录之前渲染固定文案与 `/manage` 跳转；入口不接受 icon / label / href 等配置。

```ts
import {
  DefaultAuthService,
  PermissionGuard,
  useAuth,
  usePermissions,
} from '@taicode/common-web/core'
```

`app.ts` 只负责分散声明的集中组装：auth / client / service / route / guard 与 i18n / error
分别由职责文件或目录导出，组合根逐项 import 后填入 `modules` / `runtime`。auth 实现放在独立文件，
以普通 `AuthConfig` 对象导出；不要在 `defineApp` 调用处直接编写业务实现，也不要再包一层导出
整份 `modules` 或 `runtime` 的聚合模块。
