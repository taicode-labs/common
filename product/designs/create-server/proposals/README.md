# create-server 设计文档索引

`../design.md` 是**唯一现行规格**；本目录的提案是它的输入，两者冲突时以 `../design.md` 为准。

`design.md` 用三个标记区分落地状态：**✅ 已实现**（代码里就是这个行为）、**🚧 目标**（已定案、未实现）、**📋 提案**（只是候选，未定案）。

## 现行提案

| 文档 | 主题 | 状态 |
|---|---|---|
| `T1-test-support-gaps.md` | 测试支撑的裁定：`createTestServer` 是唯一测试入口、不给槽位覆盖参数、env 结算与闸门留在框架内部 | 已裁定；其中 `createTestServer` / `reprovision()` 已实现 |
| `T3-test-client.md` | 类型化测试客户端 `TestServer.api`；不监听、env 由调用方给的纯装配 `buildApp` | 📋 提案，未实现 |
| `T4-store-seeds.md` | store 预置数据：`defineStoreSeed` + `defineStore({ seeds })` | ✅ 已实现 |
| `T5-unit-testing.md` | 单元层测试 `createTestStore` / `createTestService`；`mode: 'test'` 的 env 阶梯 | 📋 提案，未实现 |

## 新增提案的约定

- 文件放在本目录，命名 `T<N>-<主题>.md`（`T*` = test-support 系列）；标题下一行写**前置**、**状态**、**结论**三段。
- 状态只有两种：`提案，未实现` / `已实现`。
- 提案定案并落地后，把结论折进 `design.md` 对应章节，并从本目录删除提案文件、从本表移除条目；只留在提案里的内容不构成规格。历史由 git 保存。
