# 后端验证工作流

## 先读脚本

执行前读取目标仓库根目录和目标 workspace 的 package scripts。不同仓库可能使用 Turbo、pnpm workspace、任务编排器或自定义脚本；优先使用仓库已有命令，不直接猜测。

## 常见验证层级

1. 先运行触及代码的窄范围测试或 typecheck。
2. 再运行目标 workspace 的 lint/test。
3. API 或生成链路变更后运行 OpenAPI/client 生成和对应 build。
4. 跨 workspace 或公共包变更再运行根目录验证。

## 数据库安全

Server 测试可能写入或清理数据库。**测试数据库隔离是强制规则**，完整要求、两道闸门、检查清单和常见违规形态见 [`test-database-isolation.md`](./test-database-isolation.md)；以下是执行时最常触发的要点。

运行测试前确认测试数据库与应用数据库隔离。测试入口统一调用 `loadEnvironment({ mode: 'test' })`，由它在同步、迁移或清理之前执行环境闸门与 Schema 闸门；不要再写第二套 env 加载或闸门包装。

测试启动必须拒绝非可清理环境（`ENV` 只能是 `development` / `test`），并且拒绝空连接串或 schema 不以 `_test` 结尾的测试配置；仅检查 `NODE_ENV`、CI 标志或变量名都不构成证明。错误文本只说明失败的闸门与 schema，不回显含密码的连接串。

注意：应用运行时 schema 不得以 `_test` 结尾。应用与测试的 schema 命名不变式同时成立时，两个目标结构上不可能相同；应修正配置，而不是移除守卫。

reset、truncate、批量清理和 destructive seed 只能作用于已通过上述闸门的测试或开发数据库。

Prisma schema 变更后显式执行项目定义的 Prisma generate/migrate 流程；不要假设所有项目的 server build 都自动生成 Prisma Client。

## Schema Migration、Seed 与数据转换

- 表结构、关系、约束、索引、事务、删除生命周期和迁移方案先遵循 [`database-design.md`](./database-design.md)；以下聚焦执行与验证顺序。
- Schema migration 负责可审计的结构变更、约束和索引；生产基础数据、开发演示数据与测试数据都使用幂等 seed，不直接混入通用 migration SQL。
- 已有生产数据需要转换时，设计独立、可观察、可重跑或可恢复的数据迁移步骤。大表按稳定游标分批处理，记录进度和失败项，不能用一次无界事务锁住全表。
- 能在停机窗口或原子部署中安全完成的内部变更，直接迁移数据并同步升级应用，不保留旧字段或双读写。只有滚动发布导致新旧实例必然重叠，或数据量要求在线迁移时，才采用临时 expand/migrate/contract；旧实例退出并校验完成后立即删除旧结构和双读写代码。
- 数据迁移开始前说明备份与恢复方式；完成后校验数量、约束、空值、抽样内容和应用读写。失败不能通过手工修改 migration history 掩盖。
- seed、数据迁移和应用启动初始化职责要明确：seed 是初始化数据的唯一来源，每个 seed 显式声明适用的 `environments`；生产、开发、测试专属数据必须拆成独立模块，禁止在同一模块里按 env 混装。启动顺序固定为 `app.ready()` → 匹配当前环境的 seeds → `onReady` 任务；生产启动执行基础 seed，但不执行任何 `clean`。数据迁移只转换既有数据，启动初始化只做可安全重复且启动必需的检查。

## OpenAPI 纯投影生成

OpenAPI 由框架的 `generateOpenApi` 纯投影入口生成，消费与运行时相同的服务定义，但不加载运行期 env、不构造 store/config/client/service、不执行 plugin、seed、worker 或 timer，也不要求数据库、Redis 或外部服务凭据。不要另造 `openapi-build`、`mode`、跳过集或入口标记来改变业务定义的装配路径。

生成入口必须与生产使用同一份 route schema、operationId 和授权元数据。生成后检查 OpenAPI diff、operationId 唯一性、client 生成 diff 和调用方编译；如果生成必须连接运行时依赖，应先重构组装边界，而不是在 CI 中注入生产凭据。

## 生成物

以下内容通常是生成物，不应手工修改：

- `web/source/clients/**` 中带 auto-generated 标记的文件
- `web/build/openapi.json`
- Prisma generated client 和 typed SQL 输出
- 各包的 `output/`

修改源文件后重新生成，并在 diff 中确认生成结果只包含预期变化。

## 完成前检查

- 查看 `git diff --check`。
- 运行目标 workspace 的 lint/test/build 中与改动相关的命令。
- 检查未提交的生成物、临时文件和 secrets。
- 汇报验证命令、结果及未运行的检查。

## 变更类型与最小验证

| 变更 | 最小验证 | 额外风险 |
| --- | --- | --- |
| 纯函数或 schema | 相关单测、typecheck | 边界值和错误消息 |
| route/service | route/service 测试、lint、typecheck | 授权、错误映射、事务 |
| Prisma schema/migration | generate、migration 校验、数据库测试 | 发布重叠、索引、数据量 |
| OpenAPI/operationId | 生成契约、生成 client、编译调用方 | SDK 方法名、权限、审计 |
| 公共包 exports | 包测试、全部消费者 typecheck/build | 同步升级、依赖方向 |
| 配置/环境变量 | 启动校验和隔离环境 smoke test | secret、默认值、部署覆盖 |

## 测试设计

测试应验证可观察行为，而不是复制实现细节：

- 单元测试覆盖纯规则、状态转换、schema 边界和错误分类。
- service 测试覆盖事务成功/失败、重复请求、权限范围和外部依赖失败。
- route 测试覆盖认证上下文、HTTP status、响应 schema 和敏感字段不泄漏。
- 集成测试覆盖真实数据库约束、迁移后的读写和关键索引查询；外部服务使用稳定的测试替身。
- 生成链路测试确认 operationId 唯一、client 方法可编译、旧调用迁移完成。
- 测试数据必须隔离，清理策略必须在失败时仍可执行；禁止把本地或生产连接串作为测试默认值。只有已通过 [`test-database-isolation.md`](./test-database-isolation.md) 两道闸门的测试库才能被清理。

## 测试 App 工厂

- route 测试通过统一工厂创建最小 Fastify app，并注册与生产一致的 validator、serializer、错误处理和必要 decorators，避免每个测试自行组装出不同协议行为。
- auth user、cookie、RequestContext、service、外部 client 和 router 通过显式 options 或测试替身注入；默认替身不连接真实外部服务。
- `overrideUser` 等测试身份类型复用真实认证契约或生成类型，不复制一套容易漂移的本地 user interface。
- 测试工厂只提供协议与依赖基础设施，不内置具体业务数据。业务 fixture 在对应测试中创建并负责清理。
- 跨测试文件的一次性资源使用测试框架的 global setup；每个文件或测试需要重置的状态使用 setup files/hooks，不能混用生命周期导致顺序依赖。

## 失败处理

命令失败时先判断是实现失败、环境缺失、生成物漂移还是测试数据污染。记录完整命令和首个有意义的错误位置，修复同一责任边界后重跑原命令；不要用跳过测试、删除生成物或扩大超时掩盖问题。
