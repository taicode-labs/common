# 测试数据库隔离（强制）

本文件是**强制规则**，适用于组织中所有包含持久化数据库测试的项目。它不是建议，也不是某个项目的本地约定；发现不合规项必须在本次改动内修复，不允许"先记下来以后再改"。

规则本身只有两句：

> **测试连接串的 schema 必须以 `_test` 结尾。**
> **应用运行时连接串的 schema 绝不能以 `_test` 结尾。**

两条命名不变式合起来，测试目标与应用目标结构上不可能相同——不需要在运行期拿两个连接串互相比较。

## 为什么是强制项

测试清理是不可避免的：为了可重复性，集成测试必须能重置数据。一旦测试连接串指向应用 schema，`deleteMany`、`TRUNCATE`、`prisma migrate reset` 就会直接摧毁开发甚至生产数据。这类事故没有"小范围"版本——它不是质量下降，而是数据丢失。

因此这里不允许用"每个项目自己决定"来处理。项目可以决定**怎么实现**，但不能决定**要不要实现**。

## 必须同时成立的两道闸门

两者缺一不可。只做其中一条都会留下真实的失败路径：

| 闸门 | 位置 | 拒绝条件 | 缺失后的后果 |
| --- | --- | --- | --- |
| 环境闸门 | 测试入口 | `ENV` 不是可清理环境（`development` / `test`） | 生产 runner 上误跑破坏性测试 |
| Schema 闸门 | 测试入口，在同步 / 迁移 / 清理之前 | 测试连接串为空，或 schema 不以 `_test` 结尾 | 配置错误时仍能同步 / 清理应用 schema |

### 环境闸门

测试入口必须显式要求"这是可清理环境"。仅检查 `NODE_ENV`、变量名或 CI 标志都不构成证明：`NODE_ENV=test` 完全可能连着生产库。

要求：

- 用项目显式声明的环境开关判断（`ENV`），不在测试不可安全清理时静默降级。
- 条件不满足时**立即失败**，并说明当前环境值以及为什么它不被接受。
- 不要在分支里用"跳过清理"代替失败；跳过清理会让测试结果不可重复。

### Schema 闸门

测试数据库初始化必须独立校验目标 schema 的命名，且必须发生在创建 / 同步 / 清理 schema **之前**。

要求：

- 连接串为空即拒绝——不能猜一个目标，也不能回退到应用连接串。
- schema 必须以 `_test` 结尾，否则拒绝执行任何同步、迁移或清理。
- 该检查只读测试入口自己的 `DATABASE_URL`，不依赖任何"应用 vs 测试"比对。

## 唯一的配置来源：测试 env 文件

测试连接串**只来自测试 env 文件**：

| 文件 | 是否提交 | 作用 |
| --- | --- | --- |
| `.env.test` | ✅ 提交 | 测试默认值：`ENV=test` + 测试库 `DATABASE_URL`（schema 以 `_test` 结尾） |
| `.env.test.local` | ❌ gitignore | 本机覆盖（例如换端口 / 换本机数据库） |

- 变量名就是 `DATABASE_URL`。**不要引入 `TEST_DATABASE_URL` 之类的第二变量**——两个变量会让"当前到底连哪个库"变成运行期推理，也让样例文件与代码读取名容易漂移。
- **不要从应用连接串派生测试连接串**。派生把"测试连哪"藏进运行期逻辑，配置在 env 文件里反而看不见；显式写一份测试 `DATABASE_URL` 是最容易审计的形式。
- **不要维护 `.env.test.example`**：`.env.test` 本身可提交，再放一份样例只会与真实文件漂移。
- env 文件**只在工作目录查找**：`.env.test` / `.env.test.local` 留在应用包内（如 `packages/server/`）。从仓库根发起命令时由 workspace runner 切到包目录，各包读自己的 env，不要合并到仓库根目录。
- 加载必须走框架的唯一 env 出口：运行期 `loadRuntimeEnvironment()`，测试 `loadEnvironment({ mode: 'test' })`。业务脚本里不出现 `.env.*` 文件名，也不出现 `process.env.ENV = ...`。

使用 `@taicode/common-server` 4.x 的项目**不要自己实现这两道闸门**：`loadEnvironment({ mode: 'test' })` 内部按固定顺序执行（测试层 → 环境闸门 → schema 闸门），`createTestServer`、`scripts/test.js` 与直连工厂的单测调的都是这一个入口，**没有包装函数**。仓内重复实现一份，只会让两侧的判定逐渐漂移。

## 命名不变式

- 应用运行时 `DATABASE_URL` 的 schema 不得以 `_test` 结尾。
- 测试 `DATABASE_URL` 的 schema 必须以 `_test` 结尾。

两项同时成立时，两个目标不可能相同。**应用 schema 命名成 `*_test` 是配置错误**：它不是"反正是测试库所以安全"，而是让应用本身跑在可被测试清理的 schema 上，必须改回正式名字，而不是放宽守卫。

## 强制检查项

新增或修改测试引导时逐条确认：

- [ ] 测试入口在同步 / 迁移 / 清理之前执行环境闸门与 schema 闸门（使用框架的 `loadEnvironment({ mode: 'test' })` 时已满足，两道闸门是它的内置步骤）。
- [ ] 测试连接串来自 `.env.test` / `.env.test.local` 的 `DATABASE_URL`，不以 `TEST_DATABASE_URL` 等第二变量覆盖。
- [ ] 不存在从应用连接串派生测试连接串的运行期代码。
- [ ] `.env.test` 已提交，且其 schema 以 `_test` 结尾；不保留 `.env.test.example`。
- [ ] 应用运行时 `DATABASE_URL` 的 schema 不以 `_test` 结尾（`.env.dev`、`.env.example`、部署模板一致）。
- [ ] `vitest.config.ts` 不注入 `ENV` / `DATABASE_URL`：测试环境身份只由 env 文件（及其本机覆盖）决定。
- [ ] 拒绝分支真的会以非零状态退出，而不是静默跳过清理。

## 常见违规形态

这些模式都出现过，并且都能通过"看起来正常"的本地测试：

- **应用 schema 直接写成 `*_test`**：最隐蔽。应用本身就跑在可被测试清理的 schema 上。
- **引入第二个连接变量**：`TEST_DATABASE_URL` 与 `DATABASE_URL` 各指一处，样例文件写一个、代码读另一个，最后到底连哪个库没人能一眼看出。
- **运行期派生**：测试目标由应用连接串临时拼出来，env 文件里看不到真实目标，审计与排障都只能靠读代码。
- **只有环境闸门**：`ENV` 检查通过后测试连到应用 schema，第一次全量清理就毁掉开发数据。
- **只有文档、没有守卫**：规范写在文档里，但入口里没有任何校验，实际项目静默违规而无人发现。
- **样例文件变量名漂移**：`.env.test.example` 与代码读取的变量名不一致，复制样例时值不生效，派生逻辑接管并落到非预期 schema。
- **把守卫当作"太严格"而移除**：守卫报错说明配置有误；修正配置，不要删除守卫。

## 修复方向

遇到"测试数据库目标不对"的报错时，按顺序判断：

1. 测试 `.env.test` / `.env.test.local` 是否配置了 `DATABASE_URL`，且 schema 以 `_test` 结尾？
2. 是否还在用 `TEST_DATABASE_URL` 或运行期派生？删掉它们，把真实目标写进测试 env 文件。
3. 应用 `DATABASE_URL` 的 schema 是否误写成 `*_test`？改回应用 schema 名。
4. 测试入口是否绕过了 `loadEnvironment({ mode: 'test' })`、自己读 `process.env`？改回框架出口，不要在仓内复制闸门。

以上四种都是改配置或改接线，不需要放宽任何闸门。

## 与其他规范的关系

- 测试设计与失败处理的总体要求见 [`workflow.md`](./workflow.md) 的"测试设计"和"数据库安全"。
- 环境变量与配置校验原则见 [`backend.md`](./backend.md) 的"动态系统配置"。
- 部署侧的应用连接串配置见 `deployment-development` 的 [`container-runtime.md`](../../deployment-development/references/container-runtime.md)。

env 文件的分层与变量名由框架统一（`@taicode/common-server` 的 `loadEnvironment`），各项目**不自定义测试连接变量**。schema 名可以因项目而异（`notice_test` / `account_test`），**隔离本身不能**。