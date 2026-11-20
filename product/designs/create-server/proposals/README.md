# create-server 设计文档索引

`../design.md` 是**唯一现行规格**；本目录的提案是它的输入与历史。两者冲突时一律以 `../design.md` 为准。

`design.md` 用三个标记区分落地状态：**✅ 已实现**（代码里就是这个行为）、**🚧 目标**（已定案、未实现）、**📋 提案**（只是候选，未定案）。

## 现行

| 文档 | 主题 | 状态 |
|---|---|---|
| `T1-test-support-gaps.md` | 测试支撑的裁定：`createTestServer` 是唯一测试入口、不给槽位覆盖参数、env 结算与闸门留在框架内部 | 已裁定；其中 `createTestServer` / `reprovision()` 已实现 |
| `T3-test-client.md` | 类型化测试客户端 `TestServer.api`；不监听、env 由调用方给的纯装配 `buildApp` | 提案，未实现 |
| `T4-store-seeds.md` | store 预置数据：`defineStoreSeed` + `defineStore({ seeds })` | 已实现 |
| `T5-unit-testing.md` | 单元层测试 `createTestStore` / `createTestService`；`mode: 'test'` 的 env 阶梯 | 提案，未实现 |

## 历史（只读）

| 文档 | 主题 | 取代原因 |
|---|---|---|
| `N1-define-server-slots.md` | 槽位口径 `resources / config / clients / services / middlewares / routers` | 被 `design.md` 的**单元模型**取代（2026-11-20）：环境连接归 store、运行期配置归 config 单元、功能中间件归 plugin |
| `N2-define-server-interface-types.md` | N1 的类型细化：分相 ctx 类型 M1–M7、`R / C / S` 泛型 | 随 N1 一起取代；现行 ctx 契约见 `design.md` §6 |
| `T2-permission-role-declaration.md` | `permission: { roles, grants }` 对象形状 | 角色改为 key 字符串数组，元数据由 `defineServer({ roles })` 声明一次（2026-11-05） |
| `M0-landing.md` | 5 个消费仓的落地顺序 | 涉及契约形态的部分已过时，只保留迁移顺序的参考价值 |
| `P1-boot-shutdown.md` | boot / shutdown 骨架与固定八步关闭序 | 关闭已改为逐单元 `dispose()` 逆序释放 |

## 新增提案的约定

- 文件放在本目录，命名 `T<N>-<主题>.md`（`T*` = test-support 系列）；标题下一行写**前置**、**状态**、**结论**三段。
- 状态只有三种：`提案，未实现` / `已实现` / `已被取代（日期）`。被取代的文档**不再修改正文**，只在头部追加状态与取代原因。
- 提案定案并落地后，把结论折进 `design.md` 对应章节，再回本表把状态改成 `已实现`；只留在提案里的内容不构成规格。
