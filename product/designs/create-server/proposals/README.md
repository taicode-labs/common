# create-server 设计文档索引

`../design.md` 是**唯一现行规格**；本目录的提案与 `../research/` 的研究是它的输入与历史。两者冲突时一律以 `../design.md` 为准。

`design.md` 用三个标记区分落地状态：**✅ 已实现**（代码里就是这个行为）、**🚧 目标**（已定案、未实现）、**📋 提案**（只是候选，未定案）。

## 现行提案

| 文档 | 主题 | 状态 |
|---|---|---|
| `T1-test-support-gaps.md` | 测试支撑的裁定：`createTestServer` 是唯一测试入口、不给槽位覆盖参数、env 结算与闸门留在框架内部 | 已裁定；其中 `createTestServer` / `reprovision()` 已实现 |
| `T3-test-client.md` | 类型化测试客户端 `TestServer.api`；不监听、env 由调用方给的纯装配 `buildApp` | 📋 提案，未实现 |
| `T4-store-seeds.md` | store 预置数据：`defineStoreSeed` + `defineStore({ seeds })` | ✅ 已实现 |
| `T5-unit-testing.md` | 单元层测试 `createTestStore` / `createTestService`；`mode: 'test'` 的 env 阶梯 | 📋 提案，未实现 |

## 历史提案（只作历史，不构成规格）

被取代的提案已收缩为存根：只保留原提案一句话、取代原因与仍然有效的结论；类型、字段表、代码块、步骤清单等可实现形态一律删除，避免被误当成规格。

| 文档 | 原提案 | 取代原因 |
|---|---|---|
| `N1-define-server-slots.md` | 槽位口径 `resources / config / clients / services / middlewares / routers` | 被 `design.md` 的**单元模型**取代（2026-11-20）：环境连接归 store、运行期配置归 config 单元、功能中间件归 plugin |
| `N2-define-server-interface-types.md` | N1 的类型细化：分相 ctx 类型 M1–M7、`R / C / S` 泛型 | 随 N1 一起取代；现行 ctx 契约见 `design.md` §6 |
| `T2-permission-role-declaration.md` | `permission: { roles, grants }` 对象形状 | 角色改为 key 字符串数组，元数据由 `defineServer({ roles })` 声明一次（2026-11-05） |
| `M0-landing.md` | 5 个消费仓的落地清单与验收 | 契约形态部分已过时；只保留单仓串行迁移的顺序与每仓注意事项 |
| `P1-boot-shutdown.md` | boot / shutdown 骨架、`prepare / compose / activate` 三阶段与固定关闭步数 | 单元模型下顺序由声明序决定，不再需要骨架阶段；现行见 `design.md` §7 |

## 研究（`../research/`，历史证据）

研究文档是当时的仓内实测与结论，**不是规格**。每份都带「历史证据，不是规格」的横幅，其中的抽象建议、目标形态与待确认清单已随设计改稿删除或改写；现行规格一律见 `../design.md`。

| 文档 | 内容 | 其中仍然有效的部分 |
|---|---|---|
| `A-response-openapi.md` | 响应包装与 OpenAPI 生成器的仓内实测 | 各仓实际的包装形态、`x-` 扩展与生成器的行为差异 |
| `B-plugins-auth.md` | 各仓插件与鉴权装配的实测 | 鉴权差异点、插件注册时机的事实清单 |
| `C-bootstrap-config.md` | 各仓启动与配置加载的实测 | 各仓实际初始化顺序 |
| `D-modular-architecture.md` | 模块化现状概述 | 现状描述；结论已并入单元模型 |
| `E-auth.md` | 鉴权方案与 `AuthService` 的依据 | 现状事实与 `AuthService` 契约的动因（行号引用已失效） |
| `F-config.md` | 配置来源与刷新机制的实测 | env / 文件 / 远程配置的来源盘点、刷新时机 |
| `G-middleware.md` | 中间件与 cors 默认值的实测 | 各仓中间件清单、cors 现状 |
| `H-release-migration.md` | release 仓迁移摩擦的实测 | 现状结构清单、迁移摩擦与结论；目标形态与删除清单已删 |

## 新增提案的约定

- 文件放在本目录，命名 `T<N>-<主题>.md`（`T*` = test-support 系列）；标题下一行写**前置**、**状态**、**结论**三段。
- 状态只有三种：`提案，未实现` / `已实现` / `已被取代（日期）`。
- 提案被取代时，把正文收缩为存根（原提案一句话 + 取代原因 + 仍然有效的结论），并回本表更新状态与取代原因；仍可实现的形态只保留在 `design.md`。
- 提案定案并落地后，把结论折进 `design.md` 对应章节，再回本表把状态改成 `已实现`；只留在提案里的内容不构成规格。
