# 问题陈述：这套设计要解决的原始问题

> 状态：**问题基线**（2026-11-17，2026-11-18 校订）。本文只写「问题」，不写方案与实现；方案见
> [`../server/design.md`](../server/design.md)（服务装配）与 [`design.md`](./design.md)（`base/app` 执行器）。
>
> 用途：后续任何设计决策（新增概念、加参数、改分层）都应该能在本文找到对应的问题。
> **找不到对应的问题，就不该进核心**——那是在给框架加「施工进度」，不是解决问题。

---

## 0. 一句话

服务开发里真正昂贵的从来不是「把 Fastify 启起来」，而是三件事：

1. **依赖关系靠人记**：谁依赖谁、谁能读 env、关闭谁先谁后，都散在代码的书写顺序和注释里。
2. **横切能力靠复制**：响应信封、错误分类、OpenAPI、配置加载、鉴权，每个仓一份。
3. **验证路径与生产路径不是同一条**：测试、出文档各有自己的装配代码，各自漂移。

这套设计只针对这三类成本。除此之外的东西（分布式、编排、插件市场、DI 魔法）都不是它的问题。

---

## 1. 原始场景

五个服务仓（`account` / `expense` / `notice` / `release` / `observai`）各自都要做同一件事：

- 连 Postgres、连 Redis、读 env、读数据库里的业务配置；
- 装 CORS / 鉴权 / 限流 / schema / 响应信封 / 请求上下文；
- 注册业务路由、起后台消费者；
- 写测试、出 OpenAPI 文档。

第一代设计（`create-server`）把这些「启动骨架」抽进了 `@taicode/common-server`，方向是对的；
问题出在**抽出来的形状**：它把「服务怎么组织自己」压成了四个槽位 + 一段自由书写的 `assemble`。
第二代（当前设计）要解决的是这个形状本身带来的问题。

---

## 2. 六个原始问题

| # | 问题 | 一句话后果 | 目标设计的落点 |
|---|---|---|---|
| P1 | 横切能力在每个仓各有一份实现 | 修一次要改五处，且必然漂移 | core 与标准插件只有一份实现 |
| P2 | 框架的内部状态被写进业务配置 | 升级框架 = 改业务代码 | 框架能力无参安装，业务侧没有开关 |
| P3 | 依赖没有一等表示，只能按槽位整层可见 | 越层调用编译期发现不了，关闭序靠人排 | 平台四层固定；功能依赖靠 `services` 对象显式引用（精度取舍见该文 §10 D1） |
| P4 | 同一份服务有三条装配路径 | 测试 / 出文档 / 生产互相漂移 | 三个入口共享同一份定义与同一份路由表 |
| P5 | 生命周期没有唯一归属 | 关闭序不可推理，复位语义不可靠 | 生命周期只在 `Unit`；框架设施不出现在业务面 |
| P6 | HTTP 游离在装配之外 | 路由依赖不可见，测试要重放装配 | 路由是声明式数据；`plugins` 不能注册路由 |

> 「落点」指 [`../server/design.md`](../server/design.md) 的目标形态；当前代码仍是模块图实现，
> 两者的差异与迁移顺序见该文 §11。

### P1 横切能力在每个仓各有一份实现

**证据**（来自五仓实测）：`response` / `openapi` / `cors` / `schema` 四个插件在 5 个仓各有一份近同构
实现（约 195 / 50 / 9 / 11 行 × 5）；配置加载手写 `config/global-config.ts` 294～415 行/仓；
`load-env.ts` 三仓 md5 相同、`expense` 缺失。

**后果**：任何一处修复都要复制五遍；漏掉一处就出现漂移——`release` 的 404 破坏响应信封、
错误响应 schema 过期，都是这么来的。

**设计回应**：core 与标准插件只有框架一份实现，且**不在包出口暴露**（能拿到就会被手工再装一遍）。

### P2 框架的内部状态被写进业务配置

**证据**：`account/packages/server/source/app.ts` 293 行里约 70 行是纯「联邦税」——
`modules: { cors: false, auth: false, schema: false, context: false, openapi: false, response: false, 'rate-limit': false }`
加 `setupCompilers` 加 `extraPlugins`。

**后果**：业务的「服务定义」里混着框架的施工进度；框架补完一项能力，所有仓都要回来删一行 `false`。
这是把「框架怎么组织自己」和「服务怎么配置」混在同一个 API 里的直接产物。

**设计回应**：模块定义只描述资源与依赖；框架能力由 core 模块无参安装，业务侧没有开关可写。

### P3 依赖没有一等表示，只能按槽位整层可见

**证据**：旧模型里 `stores` / `config` / `clients` / `services` 是四个大对象，`ctx` 是它们的**分阶段视图**；
生命周期单元**不声明依赖**（旧设计 D8 明确「无 `dependsOn`」），`init` 按对象声明序、`dispose` 按倒序，
键名只用于日志定位。`service` 能拿到整包 `clients` / `config` / `stores`。

**后果**：

- **越层与循环依赖编译期发现不了**：任何 service 都能读任何 client，只要运行时对象在。
- **关闭序靠人排**：`expense` 把 `redis.disconnect()` 排在 queue consumer 之前（consumer 共享同一
  client）；`account` 的 `onClose` 漏了 `ldapServerService.stop()`（资源泄漏）。
- **替换一个依赖要重建整包**：测试里想换掉一个深层依赖，只能把整个槽位对象重写一遍。
- **加一个依赖就是破坏性变更**：`createServices` / `initServices` / `backgroundWorkers` / `afterInit`
  四处签名各不相同（加依赖要同时改四处）。

**设计回应**：每个资源一个 Module，依赖是**模块对象的显式引用**（`dependencies: [database, config]`），
消费方从 `deps.<name>` 取；`LayerPolicy` 在**定义处**约束「哪层能依赖哪层」。关闭序由依赖图推出。

### P4 同一份服务有三条装配路径

**证据**：旧设计有 `startServer` / `generateOpenApi` / `createTestServer` 三个入口，各自跑一套装配步骤
（`core/api/steps.ts`、`core/runtime/steps.ts`、`assemble.ts`）；测试还有 `reset()` / `reprovision()`
两个原子操作和一套独立的复位步序。

**后果**：

- 三条路径必须同步维护，任何一条漏改就是「测试通过、生产挂」或「文档与实现不一致」。
- 出文档路径逼着所有模块额外遵守「不读配置 / 不建连」的约束——这条约束只服务于第二条路径，
  却要写进业务代码的注释里。
- 测试的 `reset()` 语义复杂（环绕装配、重放启动任务、刷新配置），且**永远无法证明**与生产一致。

**设计回应**：唯一路径是 `start`；测试只组装被测模块 + `startServer(app, { listen: false })`。
出文档入口已删除，待以 `generateLocalOpenApi(modules)` 重新设计（只挑文档所需的最小模块集）。

### P5 生命周期没有唯一归属

**证据**：旧模型里，资源可能属于：生命周期单元（`init` / `clean` / `dispose`）、框架级 WeakMap
（`frameworkCleanups` / `configRefreshChannels`）、`assemble` 里手写的 `onClose`、preset 里登记的钩子。
同一类资源在不同仓落在不同位置。

**后果**：关闭序不可推理；定时器与连接容易漏；`reset()` 只能按人写的步序执行，无法从图上推导。

**设计回应**：`init` / `clean` / `dispose` / `classifyError` 只挂在 `ModuleInstance` 上；
框架不再持有任何旁表，也没有框架级 cleanup 登记。

### P6 HTTP 游离在模块图之外

**证据**：旧模型的 `assemble` 是一段普通 Fastify 代码（`addHook` / `register` / 路由 / `onReady`），
不在依赖图里；插件顺序就是书写顺序，路由依赖哪个 service 只能从闭包里看出来。

**后果**：

- 「这条路由依赖哪个 service」无法从装配上读出，只能在 handler 里看。
- 插件顺序是隐式约定（内置插件靠 preset 固定序，业务插件靠书写序）。
- 测试要重放 `assemble`，不能只启一个路由模块。

**设计回应**：`fastify` / `fastify:plugin` / `fastify:router` 三层都是普通模块；
路由模块显式依赖「已经装好的 HTTP 模块」与自己的 service。

---

## 3. 根因

六个问题不是六件互不相关的事，它们来自三个根因：

| 根因 | 派生问题 |
|---|---|
| **A. 依赖不是一等公民**（槽位 + 大 `ctx` + 无 `dependsOn`） | P3、P5、P6 |
| **B. 装配路径不唯一**（三入口 + 测试专用路径） | P4 |
| **C. 横切能力没有唯一实现**（每仓一份 + 框架开关下放） | P1、P2 |

所以当前设计的核心不是「换成函数式」，而是把 A 补成一等概念（`dependencies` + LayerPolicy），
把 B 收敛成一条路径（`start`），把 C 收进 core（无参数面）。

---

## 4. 明确不解决的问题（非目标）

- **不是 DI 容器**：没有装饰器、反射、token 注册表、自动注入。
- **不是插件发现系统**：没有目录扫描、没有隐式模块、没有「按命名约定自动装配」。
- **不做运行期动态加模块**：图在 `defineApp` 时冻结。
- **不做分布式 / 多实例编排**：进程内生命周期之外的事不在范围内。
- **不追求「声明依赖就自动排序业务语义」**：依赖只决定构造与释放顺序，不决定业务调用时机；
  service 之间允许互相依赖，但调用期解析仍是业务自己的责任。
- **不恢复 `beforeXxx` 这类生命周期特例**：定时器、连接、订阅都是某个模块自己的 lifecycle。

---

## 5. 验收：怎么算这些问题被解决了

这些是可以直接检查的，不依赖主观评价：

1. **一个服务的装配入口里没有框架开关**：`server.ts` 只出现身份、四个槽位与 `routes` / `plugins`，
   不出现 `cors: false` / `extraPlugins` / 插件 `register`。
2. **阶段顺序可从定义处读出**：槽位顺序固定为 `stores → config → clients → services → plugins → routes`，
   不读实现就能说出谁先构造、谁后关闭。
3. **拿不到它不该拿的值**：`services` 的 ctx 没有 `services`，`plugins` 没有 `stores` / `env`，
   `routes` 注册期读不到任何运行期值——都是类型与实现同时做不到，不是「约定不拿」。
4. **只有一条装配路径**：生产、测试、出文档都消费同一份 `defineServer` 定义与同一份 `routes`；
   没有测试专用或文档专用的装配分支。
5. **关闭序固定且可推理**：`flushBackground → disposeServices → disposeClients → disposeStores`，
   阶段内按声明序逆序，不靠人手写清单。
6. **新增一种资源不需要改入口**：新存储写进 `stores`，新外部依赖写进 `clients`，新功能写进 `services` 的键，
   新接口写进 `routes`。
7. **出一份 OpenAPI 不需要业务写特例**：同一份 `routes` 在最小实例上重放，不构造槽位、不连数据库。

---

## 6. 附：纯模块装配暴露过的边界

这些曾是「模块图直接铺到 server 上」时出现的边界，**不属于**本文的问题基线。在
[`../server/design.md`](../server/design.md) 的形态下逐条处置如下，不再单列待解项：

| 边界 | 处置 |
|---|---|
| HTTP 插件顺序无法声明（同层并行 `setup`，无 `order`） | 槽位顺序固定：标准插件 `cors → auth → requestLimit`，业务 `plugins` 之后才是 `routes` |
| `startServer` 靠模块名发现实例与分类器 | 槽位是显式句柄，不再按名查找 |
| `handle.values` 暴露闭包里全部模块 | 没有闭包概念；`services` 是业务自己返回的对象 |
| 帮助类型擦除 `name` 字面量，依赖视图变宽 | 不存在依赖视图；槽位签名逐层收窄 |
| `clean()` 没有框架级契约；`classifyError` 没有优先级 | `Unit.clean` 是契约；分类器按 `stores` 声明序串链，第一个非 `null` 生效 |
| `env` / `redis` / `config` 模块名写死，一个 app 一个实例 | 服务本来就是单实例；存储键由业务自己命名 |
| base 的 `AppLogger`（2 级）与 server 的 `LoggerLike`（4 级）契约分裂 | server 不再经 `base/app` 装配，只保留 `LoggerLike` |

---

## 7. 与其它文档的关系

- [`../server/design.md`](../server/design.md)：服务装配的唯一设计文档（`defineServer` + 槽位 + 路由）。
- [`design.md`](./design.md)：`base/app` 通用模块执行器的设计，与服务装配面不重叠。
- [`usage-web.md`](./usage-web.md)：web 侧写法。
