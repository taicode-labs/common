# `defineServer` 槽位口径（已取代）

> **状态**：**已被 `design.md` §10-35 取代**——`defineServer` 收口为「`app` 身份块 + 四个工厂槽位（`stores` / `config` / `clients?` / `services`）+ 第二个入参 `assemble`」。现行规格以 `design.md` 的 §3.2 / §3.3 / §4 / §6 为准。
>
> 本文只保留仍然成立的分层事实与推导过程（`design.md` §11-1）；所有可照抄的规格（类型定义、可见性矩阵、步序、调用方示例）已删除，历史由 git 保存。

---

## 1. 仍然成立的分层事实

### 1.1 槽位顺序 = 构造顺序

`stores` → `config` → `clients` → `services`，`assemble` 最后。顺序不是排版，每一段都由前一段的能力决定：

- **`stores` 最先，只读 `env`**：存储的连接串（`DATABASE_URL` / `REDIS_URL`）是引导期约定，不能来自业务配置，否则「配置要数据库、数据库要配置」成环。`env` 因此**只属于引导期**，运行期各层一律看不到它。
- **`config` 可读 `stores`**：业务配置允许从数据库加载；`config` 的 ctx **没有 `services`**，所以「配置依赖服务」在编译期就写不出来。
- **`clients` 在 `config` 之后、`services` 之前**：外部客户端的地址 / 凭证来自业务配置，而它又必须被多个 service / 插件**共享同一实例**（各自私建会重复连接池、重复鉴权、配置散落）。`services` 的 ctx 不含 `services`（禁止互依），因此这层共享只能有一个正式阶段。
- **`assemble` 最后**：拿到 `app` / `log` / `config` / `clients` / `services`，写普通 Fastify。

### 1.2 可见性由签名决定，不靠约定

「谁该看见什么」写在各阶段 ctx 的类型里，越层访问是编译错误：

- `services` 的 ctx **没有 `services`** → service 互依写不出来；
- 运行期任何阶段（`clients` / `services` / `assemble`）**没有 `env`** → 需要 env 派生的值一律经 `stores` / `config` 拿；
- 业务代码只有 `assemble` 拿得到 `app` → 路由与钩子只有一个注册处，其他槽位无法偷偷注册路由（这也是 `generateOpenApi` 只可能从 `assemble` + 系统路由取文档的结构前提，`design.md` §7.1）。

### 1.3 单元口径

- 槽位返回**扁平对象**，**对象键即单元名**（报错定位 / 日志跟踪）；不设 `name` 字段。
- 按**声明序** `init` / `clean`、**倒序** `dispose`；没有 `dependsOn`、没有拓扑排序、没有环检测（`design.md` §4.1）。
- 存储**只构造、不建连**：db / redis / cache 一律惰性包装，首次真正使用才连——「出 spec 不连库 / 不连 Redis」因此是结构性的，不靠调用方自律。
- 数据层错误分类器由**每个存储自己声明**（单元上的 `classifyError`），框架按声明序合成；没有「在 ctx 上注册」的旁路（`design.md` §4.4）。

## 2. 已撤销的部分（不得再作为规格出现）

- **`middlewares` / `routers` 两个槽位**：Fastify 没有中间件，只有插件；插件与路由本身就是 Fastify 的能力，不需要框架再包一层。二者合并为 `assemble` 里的普通 Fastify 代码，**书写顺序即注册序**（`design.md` §3.2 / §4.2）。
- **六个工厂 + 身份块 + 权限声明**的顶层形状：收敛为「`app` 身份块 + 四个工厂 + `assemble`」；`clients` 可省略（省略即空客户端包）。
- **项目级 `ServerTypeRegistry` 声明合并**：类型改回从工厂推导的五个泛型（`defineServer<Env, Stores, Config, Clients, Services>`），`design.md` §3.2.1 / §10-31 / §10-35。
- **`ctx.disposer` / `registerClassifyError` / `setup()`**：常驻资源必须**作为单元返回**并在 `init()` / `dispose()` 里管理；分类器写在单元的 `classifyError`；铺结构 / 迁移归 npm script（`design.md` §4.1）。
- **「`routers` 不可见 `config`」**：`assemble` 的 ctx **包含 `config`**（稳定 Proxy 活视图），路由 handler 里读配置是允许的（`design.md` §6）。
- **八步关闭**：关闭序收敛为四阶段 `flushBackground → disposeServices → disposeClients → disposeStores`，阶段内逆序（`design.md` §7.3）。

## 3. 诉求 → 落点（仍然成立）

| 诉求 | 现行落点 |
| --- | --- |
| 约束 service 格式 + 自动 `init` / 回收 | 单元生命周期 `init` / `clean` / `dispose`，框架按槽位执行（`design.md` §4.1） |
| 业务代码拿 services、**禁 service 互依** | `assemble` 的 ctx 有 `services`；`services` 的 ctx 没有 `services`（编译期禁止） |
| 统一配置加载 | 独立 `config(ctx)` 槽位；时机 / 自动刷新 / 重试由框架管（`design.md` §10-13） |
| 统一错误 handler | 框架内置 `setErrorHandler`：`UserError`→400 / `SystemError`→500；业务只抛 |
| 统一初始化数据库等有状态设施（可自定义） | `stores(ctx)` 槽位：db / redis / cache 由各仓**自己构造**，框架不提供 Prisma 工厂 |
| 类型友好 | 槽位类型从工厂推导；`assemble` 的 `ctx.services` / `ctx.clients` 是强类型视图，不再需要手写 cast |
