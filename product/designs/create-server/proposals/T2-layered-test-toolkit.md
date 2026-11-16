# T2：分层测试工具（已撤销）

> 前置：`design.md` §7.4 / §7.5 / §10-32、`T1-test-support-gaps.md`。
> 状态：**已撤销**。本文曾主张按层提供单元句柄与 core-only app；该方案已被 `design.md` §7.5 的「唯一测试对象 + 两个原子操作」取代。按 §11-1，本文只保留**否决理由**与仍然有效的现状事实，**不含任何可照着实现的规格**。现行规格以 `design.md` §7.5 为准。

---

## 1. 仍然有效的问题证据

`createTestServer` 曾只被当作集成测试工具，业务日常写的单元 / 单路由用例没有框架出口，于是各仓自己补：

| 证据 | 现状 | 后果 |
| --- | --- | --- |
| `expense` / `notice` / `release` / `observai` 各一份 `source/test/app.ts` | 手拼 Fastify + zod compiler + 响应处理 + 假 `request.user` / `request.token`，可挂若干 router | 同一批动作四份副本；`expense` 那份自行注册 `createResponseHandler()`，与 core 信封是**两份实现** |
| account 各模块手写 `createServiceContext(...)` | 自带 `as unknown as` 补类型 | 绕过类型检查；ctx 形状随生产演进时静默失配 |
| account `inject` 包装约 15 份 | 仓内小工具 | 单仓问题，留在仓内 |
| 假 user 注入约 30 处 | `decorateRequest` + `onRequest` 塞假用户 | 与「鉴权走真实链路」的集成测试形成两套用户来源 |

**这个缺口是真实的**：只给 `createTestServer` 而不回答「单测怎么写」，各仓就会继续各造一套 harness。差别只在补法。

## 2. 当时的判断（已否决）

提案主张按「跑哪几段」分层：

| 层 | 当时的工具 | 当时的理由 |
| --- | --- | --- |
| 单元 | 阶段句柄（传入工厂、返回 ctx + 产物 + 生命周期） | 只执行一个工厂，便宜、能测构造期 |
| 单路由 / 中间件 | core-only Fastify（`createFastify` + `registerCore`）+ 可 partial 的 services / clients | 保留真实 core，去掉业务槽位 |
| 集成 | `createTestServer` | 完整装配 |

## 3. 为什么撤销

1. **它把「依赖」重新做成了可勾选的输入。** partial `stores` / `config` / `clients` 加缺键 Proxy 读即抛，等于承认「测试可以用半套存储、假 service」——这正是要消灭的虚假 mock；真实服务的配置从 DB 派生、权限目录在 ready 时注册、缓存失效发生在服务内部，手拼 ctx 把这些链路全部绕开。
2. **单路由层的「真实」是假的。** core-only app 保留了信封与 schema 守卫，却把真实中间件链、真实鉴权、真实 `services` 全部拿掉；而这三者恰恰是最容易配错、最需要被验证的部分。用 `requestUser` 直接塞用户，更让「路由是否真的受保护」无法被证明。
3. **单元句柄不自动跑 `setup()` / `init()` 是把生产语义切成了两半。** 生产装配一定跑它们；测试要证明的是「这套装配跑起来对不对」，不是「工厂被调用一次对不对」。需要观察生命周期，就在真实装配上观察。
4. **多套装配必然漂移。** 分层工具一旦成为公共 API，就要与 core 的每次契约变更同步；它本身会变成一个需要维护的平行实现。
5. **成本论证站不住。** 「单元测试不连库所以更快」在真实服务里多数是虚构：配置、权限、缓存都要真实依赖。真正贵的是**每用例重新装配**，而这个问题由 suite 级建一次 + 逐用例 `reset()` 解决，不需要砍掉装配。

## 4. 现行做法（规格在 §7.5）

- **唯一构造器** `createTestServer(server)`：service / store 单元、单路由 / 中间件、集成都用它；跑与 `startServer` 逐行相同的装配，只去掉 listen 与信号处理器，不接受槽位覆盖。
- **单测 = 跑完整槽位再取一个**：`testServer.services.*` / `testServer.stores.*` 是真实装配产物；外部叶子从生产工厂的参数缝注入。
- **单路由 / 中间件 = 真实 app**：`testServer.app.inject()`，身份走真实 `testServer.auth.issueSession()`。
- **用例间复位**：`reset()`（闸门 + 四步，实例不变）默认；`reprovision()`（四步，返回新实例）只用于换环境。
- **同一套 `testdata/`**：所有用例共享基线，`clean()` + `load()` 在 `reset()` 里按固定顺序串起来。

## 5. 因此不得再出现

`createTestResources` / `createTestConfig` / `createTestClients` / `createTestService` 句柄，`createTestMiddlewareContext` / `createTestRouterContext` / core-only app，ctx-only 单元构造器，partial 依赖 + 缺键 Proxy，`requestUser` / `requestToken`，`autoInit`、显式阶段驱动——都只能以「已撤销」的陈述出现（`design.md` §11-2 已登记）。

`T3-shared-test-auth.md` 的 `testServer.auth` / `services` 槽位 `auth` 键组合定义 / `testAuth` 替身**不是**分层工具：它们跑在 `createTestServer` 的同一台真实装配上，不提供阶段句柄、不提供 core-only app、不 partial 依赖，**不恢复**本文任何已撤销方案（`design.md` §10-33）。
