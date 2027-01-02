# Command 架构规范

> 状态：现行规范。适用于所有共享业务单元、同时提供多个进程入口的服务。

## 1. 定位

CLI 是服务自身的**受信任本地控制面**，用于部署初始化、故障恢复、服务凭据、诊断和机器可编排的核心操作。它不是第二套管理 API，也不是数据库脚本入口。

每个项目在 `packages/` 下与 `server`、`console` 同级提供 `command`：

```text
packages/
  server/      HTTP / worker 等长期运行进程
  console/     Web 管理界面
  command/     与服务同名、可直接执行的本地控制面
```

项目 CLI 名称与项目同名，例如 `account`、`observai`。项目拥有自己的业务命令；`@taicode/common-command` 只拥有参数、输入、secret、确认、输出、退出码和生命周期机制。

## 2. 第一性原则

1. **一个业务规则只有一个实现。** CLI 调用正式领域 service，不复制 service 逻辑，不直接写业务表。
2. **按宿主需要直接组合模块。** CLI 在自身 `modules` 中声明需要的 store / config / client / service，并通过 `createCoreContext({ manifest, modules })` 得到对应依赖图；它不依赖 `common-server` 或 Fastify。`core` 不是一个必须预先定义的根对象。
3. **控制面不能绕过 HTTP 契约。** 权限、审计、缓存失效、领域校验和状态转换必须与在线管理操作走同一个领域能力；CLI 只改变调用者身份和交互方式。
4. **服务边界不因组合部署消失。** 组合部署由各服务 CLI 分别初始化，编排器负责顺序；任何服务都不得通过自己的 CLI 读写另一个服务的数据库。
5. **可自动化优先。** 同一个命令必须同时支持人工交互、受控 CI、稳定 JSON 和明确退出码。

## 3. 公共运行时

`@taicode/common-command` 提供：

- `defineCommand({ manifest, modules })`：声明项目 CLI 根配置；`defineOperation({...})` 声明一条命令。
- `runCommand`：注册 Commander 命令树、解析输入、调用 service、输出结果并关闭资源。
- `createCoreContext(definition)`：消费带 `manifest` 与 `modules` 的普通组合定义，构造 store / config / client / service 图，不创建 Fastify、不注册路由、不执行 plugin / ready task、不监听端口；只在显式声明时运行 seeds。
- 统一通用参数：`--json`、`--yes`、`--non-interactive`、`--verbose`、`--cwd <directory>`，以及命令声明支持的 `--dry-run`。

`createCoreContext` 与 `startServer` 使用同一套层序：stores → configs → clients → services。server 与 command 各自在自己的 `modules` 中组合需要的单元，不先构造一个全局 core 根对象。它不执行 plugin，因此领域 service 不得依赖「某个 HTTP 插件恰好已经运行」才能工作。

command 不拥有第二套配置加载器。`runCommand` 必须调用 `common-core` 的
`loadEnvironment({ cwd })`，与 server 使用相同的 `.env.dev` → `.env` → `.env.local`
分层、覆盖顺序和外部环境变量优先级。默认工作目录是进程当前目录，因此可以从项目根启动；
不在项目根启动时必须显式传入 `--cwd <项目根>`。`--cwd` 只改变配置解析根目录，不隐式修改
进程全局工作目录。

命令根定义与 server 使用同一组合风格：

```ts
export const command = defineCommand({
  manifest: {
    identity: appIdentity,
  },
  modules: {
    stores: [memoryStore],
    configs: [settings],
    clients: [profileClient],
    services: [todoService],
    commands: [
      defineOperation({
        name: 'todo list',
        summary: '列出待办',
        uses: [todoService] as const,
        input: z.object({}),
        run: (context) => context.services.todo.list(),
      }),
    ],
  },
})
```

`manifest.identity` 同时决定 CLI 名称、帮助标题和版本。`defineOperation` 是普通的单条命令
声明：`uses` 直接引用 service 单元，类型系统据此推导 `context.services`；入参 schema 推导
`run` 的输入类型。`modules.commands` 只声明这个宿主新增的命令入口，不再需要先绑定业务
modules 的二次工厂。`defineCommand` 会校验每条 operation 引用的 service 确实属于本 CLI 的
`modules.services`，运行时也只向它暴露这些依赖。

### 为什么第一版不增加「本地专用 HTTP 接口」

CLI 的核心使用场景包括主进程无法启动、配置损坏和应急恢复。如果业务命令必须连接
正在运行的 server，这些场景恰好会失效；如果为了 CLI 再启动一套 HTTP 装配，则等于
维护第二个进程入口和第二套鉴权边界。`createCoreContext` 直接消费 CLI 自己的
模块组合并调用正式 service，已经保证业务规则只有一个实现。

CLI 的安全边界是「能够以服务运行用户身份执行本机命令」这一操作系统权限。需要跨主机
或远程执行的能力仍走正式管理 API，而不是把控制命令伪装成仅本机接口。

## 4. 什么能力进入 CLI

只有满足以下至少一类的能力进入项目 CLI：

1. **首次初始化与幂等确保**：创建引导管理员、初始化基础配置、确保服务凭据。
2. **应急恢复**：重置本地密码、撤销会话、授予超管、解封、解除冻结。
3. **部署生命周期**：数据库迁移状态、迁移执行、显式执行 seeds。
4. **服务间身份**：签发、轮换、停用服务凭据。
5. **现场诊断**：数据库连通性、核心 service 健康、组合部署依赖校验。
6. **机器可编排的核心维护动作**：必须可重复执行、可确认、可输出稳定结果，且不适合在线页面操作。

以下能力不进入 CLI：

- 普通资源 CRUD、组织/角色编辑、页面字段配置和日常系统配置编辑。
- 绕过领域规则、权限或缓存失效的 SQL、Prisma 模型更新、Redis 写入。
- `eval`、动态脚本、任意 shell 字符串、通用数据库浏览器。
- 为了部署方便而跨服务写库，或把多个服务的初始化 SQL 塞进一个 bootstrap 脚本。

部署基础设施命令可以使用受控的迁移工具进程，例如 `database migrate` 调用 Prisma CLI；这是基础设施生命周期入口，不是业务数据写入通道。

## 5. 命令声明契约

每条命令必须声明：

- 稳定名称与摘要。
- `uses`：直接列出真正调用的 service 单元；运行时按单元名投影，并且只暴露这些 service。
- Zod `input`：位置参数、选项、重复选项和默认值在进入 service 前完成校验。
- secret 来源：stdin、权限受限文件或交互输入；禁止通过普通命令行参数传 secret。
- 行为：是否修改数据、是否需要确认、是否运行 seeds、是否需要模块 context、是否支持 dry-run。
- 返回值：人类输出或 `--json` 的稳定 `data`；错误只使用稳定 code。

命令实现只做三件事：组装 service 入参、调用领域能力、格式化结果。不得在命令内重新实现业务状态机。

## 6. Secret 与确认

- secret 默认从 `--<name>-stdin`、`--<name>-file <path>` 或交互式无回显提示读取。
- 同时提供两个来源必须失败；非交互环境缺少必填 secret 必须失败，不能阻塞等待。
- 写出的环境文件使用 `0600` 权限；日志、错误和 JSON 错误体不得包含 secret。
- 显式密码和自动生成密码互斥。
- destructive 或声明 `confirm` 的命令必须确认；自动化环境必须显式传 `--yes`。
- 命令支持 `--dry-run` 时，必须保证不写数据，并在结果中明确 `dryRun: true`。仅声明支持但实际写入是缺陷。

## 7. 幂等与并发

- 初始化、ensure、恢复类命令默认幂等；重复执行返回稳定结果，不能创建重复管理员、重复活动凭据或重复绑定。
- rotate 类命令必须停用旧凭据后再签发新凭据；同一服务的活动凭据最多一个。
- 状态恢复类命令在目标状态不存在时返回 `changed: false`，不视为失败。
- 对并发敏感的写操作应在领域 service 内保证原子性或使用数据库唯一约束，不能只靠 CLI 单进程假设。

## 8. 输出与退出码

退出码固定：

| 退出码 | 含义 |
| --- | --- |
| `0` | 成功 |
| `1` | 未分类运行失败 |
| `2` | 参数、选项、输入或 secret 来源错误 |
| `3` | 业务前置条件失败（`UserError` 或领域未就绪） |
| `4` | 用户取消或自动化缺少确认 |

`--json` 成功输出：

```json
{ "ok": true, "command": "service-credential ensure", "data": {} }
```

`--json` 失败输出：

```json
{ "ok": false, "command": "service-credential ensure", "error": { "code": "USER_NOT_FOUND", "message": "用户不存在" } }
```

调用方只依赖 `ok`、`command`、稳定错误 code 和退出码，不解析人类日志文案。

## 9. 组合部署

多个服务组合部署时：

1. 各服务用自己的 CLI 执行自己的迁移和 seeds。
2. Account CLI 创建引导管理员并签发供目标服务使用的服务凭据。
3. 目标服务 CLI 只读取 Account 签发的凭据并验证自身调用能力，不读取 Account 数据库。
4. 目标服务 CLI 生成和持久化自己拥有的 secret，例如本地加密密钥。
5. 编排器只负责等待依赖、传递权限受限文件和执行顺序。

任何名为 `xxx-bootstrap` 的跨服务数据库脚本都是架构违规；应删除并替换为领域命令与编排。

## 10. 打包与测试

- `packages/command` 必须有可执行 `bin`、独立构建配置和发布产物。
- 构建产物直接执行，不依赖源码路径、tsx 或开发依赖。
- 公共运行时测试覆盖输入校验、重复选项、JSON、确认、secret、`--cwd` 配置加载、错误退出码、资源关闭与 plugin 不执行。
- 项目 CLI 至少覆盖命令目录、帮助/版本、关键输入校验，并在真实数据库或测试 schema 上覆盖初始化、恢复和凭据幂等。
- 容器镜像把 CLI 固定安装到 `/app/bin/<service>`，不写入 `/usr/local/bin`，也不修改
  `PATH`；启动脚本、迁移 Job 和运维文档必须显式使用这个绝对路径。迁移所需的
  schema / migrations / config 必须放进同一制品。
