# Module 应用到 server 的遗留问题

> 状态：**评审结论**（2026-11-17）。范围：`base/app` 的 Module 图执行器在 `common-server` 落地后，
> 仍然没有闭合的问题。
>
> 本文不是原始问题基线（那在 [`problems.md`](./problems.md)），而是**基线之外**的边界：
> 其中既有「原始问题没解干净」，也有「新体系自己引入的复杂度」。每条都标了证据与建议，
> 处理前先判断它属于哪一类——后者要么接受为代价，要么从设计里删掉，不要为它再开一套并列机制。

---

## 0. 结论

迁移完成后，六个原始问题在**写法**层面已经解决：装配里没有框架开关（P2）、依赖是显式模块引用（P3）、
测试与生产走同一条 `start`（P4）、关闭序由逆序 `dispose` 推出（P5）、HTTP 是普通模块（P6）。
剩下的问题集中在三个地方，它们的共同点是：**只能靠约定，类型系统或执行器都不保证**。

1. **HTTP 装配链没有强制**：`core` / `standardPlugins` 可以缺席，路由直接依赖 `fastify` 也能注册，
   编译、启动、单测都不会报错。
2. **同层并行 `setup` 与 Fastify 注册顺序之间存在不可声明的耦合**：框架内部顺序固定，
   一旦出现第二个插件模块就无法表达先后。
3. **运行时入口仍在图之外做隐式发现**：`startServer` 按模块名找实例、直接读 `process.env`，
   testdata 按目录全局扫描。

下面按影响面分三档：P0 会让生产行为不正确，P1 会降低测试可信度，P2 是类型与命名契约。

---

## 1. P0：会让生产行为不正确的

### 1.1 HTTP 装配链没有强制，`core` 可以缺席

**证据**

- `serverLayers` 允许 `fastify:router` 直接依赖 `fastify`（`packages/server/source/core/runtime/layers.ts:35`），
  路由不需要经过 `core` / `standardPlugins` 就能注册。
- `startServer` 只在 `values.core` 存在时写入分类器
  （`packages/server/source/core/start-server.ts:71`）；响应信封、schema 守卫、请求上下文、
  OpenAPI 也都是 `core` 内部注册的。
- [`usage-server.md`](./usage-server.md) §0 的说法是「装了标准插件就是 `standardPlugins`，否则 `core`」，
  但这是文字约定，没有类型或启动期校验。

**后果**：一个路由模块如果把依赖写成 `fastify` 而不是 `core`（或业务把 `http` 参数传错），
类型检查通过、启动成功、测试也可能通过；生产上却少了统一响应信封、schema 校验、错误分类和
request id。这是「P6 说 HTTP 在图上」，但图并不保证 HTTP 链完整。

**建议**：把 `fastify → core → standardPlugins` 收敛成一个 `createHttpStack(...)` 工厂，
只把最终 HTTP 模块交给路由；或者在装配校验里加一条「闭包中存在 `fastify:router` 就必须存在 `core`」。
前者更彻底，也顺带解决 §2.3 与 §3.1 的一部分。

### 1.2 同层并行 `setup` 与 Fastify 注册顺序

**证据**

- 同层模块并行 `setup` + `init`（`packages/base/source/app/app.ts:149`，`Promise.allSettled`）。
- `standardPlugins` 内部顺序固定 `cors → auth → requestLimit`，因为限流键要读已解析的
  `request.user`（`packages/server/source/core/framework/standard-plugins.ts:40` 附近的注释）。
- `Module` 没有声明注册顺序的字段，`fastify:plugin` 也不允许依赖另一个业务插件来决定先后
  （它允许依赖自身，但依赖只保证批次，不保证同层先后）。

**后果**：`standardPlugins` 内部可靠；但只要出现第二个 `fastify:plugin` 模块（业务插件、
审计 hook、租户解析），它与 `core` / `standardPlugins` 谁先注册就取决于闭包下标与异步调度。
`auth` 的 `preValidation` 必须早于限流、审计要读 `request.user`、错误处理 hook 想包住所有路由——
这些真实需求目前无法表达。

**建议**：不要在 base 加数字 `order`。如果业务插件是必要能力，用显式的
`after: [module]`（依赖已存在，只是同层不排序）；如果不需要，就在 §1.1 的 `createHttpStack`
里把插件位收成框架内部实现，业务根本没有第二个插件位。

### 1.3 OpenAPI「最小模块集」与依赖闭包矛盾

**证据**

- [`design.md`](./design.md) §9.6 的目标形态是「只挑 `env` / `config` / `fastify` / `core` / 路由，
  不构造 store / client / service」。
- 但路由模块的 `dependencies` 里就有 service，`systemRoutes` 也依赖 `config`，而 `config` 依赖
  `env` + 声明的 store；闭包必然把它们全部带进来。

**后果**：想「不构造 store 只出文档」在当前图模型下不可能。强行实现只有两条路：
要么启动整张图（等于跑一次生产装配，需要 DB / Redis），要么为文档另写一条装配路径——
后者正是 P4 要消灭的东西。

**建议**：把 `generateLocalOpenApi` 定义为「同一张图 + 把所有非 HTTP 模块替换成 stub」，
而不是「挑选最小模块集」。路由的注册期本来就不允许调用 service（usage §3.2），
所以 stub 是可行的；这样不引入第二条路径，也不需要新概念。

### 1.4 `startServer` 在模块外读 `process.env`

**证据**：`packages/server/source/core/start-server.ts:166` 的 `resolvePort()` 直接读
`process.env.API_PORT`；而 `env` 模块的值已经由入口的 `loadEnvironment()` / `resolveAppEnv()` 结算。

**后果**：dotenv 分层、测试层、进程注入对端口不生效；测试换端口只能改 `process.env`；
同一份运行时配置有两套读取方式，与「运行期不读 env」的规则相冲突。

**建议**：端口与 host 从 `values.env`（或 `config.server`）读取，`options.port` 只作显式覆盖；
`API_PORT` 的兼容读取留在 `loadEnvironment` 一层。

---

## 2. P1：会降低测试可信度的

### 2.1 testdata 是目录全局的，与图无关

**证据**

- `discoverTestDataModules()` 默认扫描 `cwd/testdata`
  （`packages/server/source/core/test-support/testdata.ts:352`）。
- `startServer` 只要图里能解析出 fastify 实例、且 `ENV` 属于可清理环境，就装载**全部**脚本
  （`packages/server/source/core/start-server.ts:176`）。
- [`usage-server.md`](./usage-server.md) §6 建议单测「只组装被测模块」，但同一个 `startServer`
  仍会执行整个服务的 testdata。

**后果**：单元测试只启动一个路由模块，也会跑整份种子（可能几分钟、写开发库）；
测试无法声明「我只需要这几个脚本」；在别的 cwd 跑测试则静默不加载，用例悄悄失去数据。

**建议**：把 testdata 变成模块（例如 `testdata` service，由测试显式列入根），或给 `startServer`
增加 `testdata?: false | string[]`，默认不自动扫描。目录发现可以作为 CLI 的便利，但不能是
测试路径的隐式行为。

### 2.2 `clean()` 没有契约，也没有失败隔离

**证据**

- `packages/base/source/app/app.ts:214` 顺序调用各模块 `clean`，任一抛出会中断后续模块。
- `config` 模块没有 `clean`（`packages/server/source/core/framework/config.ts` 只实现了 `dispose`），
  刷新定时器与活视图都跨用例保留。
- `cache` 模块没有 `clean`（`packages/server/source/redis/modules.ts` 只实现 `dispose`），L1 跨用例保留。
- 但 [`usage-server.md`](./usage-server.md) §3.1 / §4 承诺 `clean()` 恢复到 `init()` 基线。

**后果**：前一个模块 clean 失败，后面的模块不会被复位，污染下一个用例；config / cache 在
clean 之后仍是旧值，而且没有手动 refresh 入口（`runtime/config.ts` 只导出 `readConfigKey`），
测试只能等 60 秒或重建整张图。文档承诺的是「恢复基线」，实现是「best-effort」。

**建议**：三选一并写进契约——(a) clean 逐模块 `try/catch` 并聚合错误；(b) 框架模块实现 clean
（config 重新 `load`、cache 清 L1）；(c) 文档明确 clean 只是 best-effort，测试隔离靠重建图。
当前最危险的是文档说了 (b)，实现是 (c)。

### 2.3 `startServer` 靠模块名发现，identity 用 `as never` 传入

**证据**

- `resolveAppInstance` 按 `core` / `fastify` 两个名字取实例
  （`packages/server/source/core/start-server.ts:157`）。
- 分类器只写入 `values.core`（同文件 `:71`）。
- identity 通过 `inputs: { identity } as never` 注入（同文件 `:58`）。

**后果**：业务重命名 HTTP 模块、或在 `core` 外包一层，`startServer` 会静默降级
（分类器不装、`ready()` 落到错误的实例或直接报「没有 fastify 实例」）；identity 形状错误编译期不可见。

**建议**：让 `startServer` 接收显式的 HTTP 入口模块（`startServer(app, { http: core, ... })`），
由调用方给出而不是按名字猜；identity 用泛型/重载校验，去掉 `as never`。

---

## 3. P2：类型与命名契约

### 3.1 `HttpModule` / `AnyModule` 擦除 `name`，推荐写法又把擦除带进业务

**证据**

- `HttpModule` 把 `name` 固定为 `string`（`packages/server/source/core/framework/standard-plugins.ts:31`）。
- 框架内部因此只能靠 cast 取依赖：`values[options.http.name] as ...`、
  `deps as unknown as Record<string, unknown>`（`system-routes.ts`、`standard-plugins.ts`、`core.ts`）。
- [`usage-server.md`](./usage-server.md) §3.2 让业务路由工厂写 `http: HttpModule`，等于把同样的
  擦除带进每个服务。

**后果**：`deps` 多出 `string` 索引签名——拼错的依赖名不会报错，而是得到 `{ fastify }`；
框架自身在 HTTP 边界上失去类型安全。这与 P3「依赖是一等表示」的目标相悖。

**建议**：`HttpModule<Name extends string = string>`，业务侧用 `HttpModule<typeof core.name>`；
更好的是工厂签名直接用 `Http extends HttpModule` 推导（框架内部已经这么写）。
文档示例应改成 `http: typeof core` 或泛型参数，不要导出一个宽化的注解。

### 3.2 保留名与单例只是约定

**证据**：`env` / `redis` / `config` / `fastify` / `core` / `systemRoutes` 的 `name` 都在工厂里写死；
[`design.md`](./design.md) §3 已承认「单例不是 layer 能表达的」。

**后果**：同一 app 内无法表达第二个 Redis 集群 / 第二份配置；业务模块误用保留名只会在
`defineApp` 报「名字重复」，错误信息不会指出这是框架保留名。

**建议**：显式声明保留名集合并给出针对性错误；或者让框架模块名由工厂参数决定，
`startServer` 改为按引用发现（与 §2.3 合并解决）。后者是根治，前者是低成本兜底。

### 3.3 `values` 暴露私有模块

**证据**：`start` 返回的 `values` 包含闭包里全部模块；`standardPlugins` 的私有 `rateLimit`
模块也会出现在 `handle.values`（`packages/server/source/core/framework/standard-plugins.ts:92`）。

**后果**：「私有」只靠不导出；测试或业务仍可 `handle.values.rateLimit` 拿到并调 `clean` / `dispose`，
破坏归属。`design.md` §9.7 的「根决定导出面」尚未实现。

**建议**：实现前至少在文档写明 `values` 不是公开契约；实现后只暴露根（或显式导出面）。

### 3.4 健康检查靠鸭子类型

**证据**：`createSystemRoutesModule` 的 `healthServices` 遍历模块值上可选的 `health()`
（`packages/server/source/core/framework/system-routes.ts:35`）。

**后果**：方法名拼错（`healt`）会静默跳过，`/health` 永远正常；同步/异步、抛错语义都没有契约。

**建议**：在 `ModuleInstance` 增加可选的 `health?(): Promise<boolean>`，或定义 `HealthService`
接口并约束 `healthServices` 的元素类型。

---

## 4. 记录但不建议本轮处理

- **logger 双层契约**：base 的 `AppLogger`（`debug` / `error`）与 server 的 `LoggerLike`（四级）
  分裂，所有模块都要 `normalizeLogger` 包一层。可以统一为「base 只要求两级，server 的 `normalizeLogger`
  作为适配」，不属于本轮。
- **目录 / 导入边界没有工具强制**：`design.md` §10 已建议 dependency-cruiser；
  类型系统管不了跨文件直接 import。
- **`cors?: boolean` 是废弃参数**：标准插件默认装 CORS，五个仓里只有 account 曾经想关掉，
  现在也没有真实使用方；应删除，而不是继续作为配置面。
- **`normalizeLogger` 的重复调用**：统一 logger 契约后可以删掉。

---

## 5. 建议的修复顺序

1. **`createHttpStack` + `startServer` 接收显式 HTTP 入口**：一次解决 §1.1 / §1.2 / §2.3 / §3.1 的大部分。
2. **testdata 改为显式模块或显式脚本列表**（§2.1）：它直接影响单测的速度与隔离。
3. **`clean()` 契约定稿**：失败隔离 + config / cache 实现 clean，或降低文档承诺（§2.2）。
4. **端口从 `env` 模块读取**（§1.4）：小改动，去掉双读路径。
5. **`generateLocalOpenApi` 用 stub 装配实现**（§1.3）：等出文档重新排期时再做。
6. **其余类型与命名**（§3.2–§3.4）：随手修，不单独排期。

---

## 6. 与其它文档的关系

- [`problems.md`](./problems.md)：原始问题基线；§6 的待解项现在收敛到本文。
- [`design.md`](./design.md)：现行方案；§9 的待决问题与本文 §1.3 / §3.3 对应。
- [`usage-server.md`](./usage-server.md)：标准写法；§6 的测试建议与本文 §2.1 / §2.2 有冲突时，
  以本文的结论为准，待实现后再改回。
