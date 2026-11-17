# base/app：Module 图 + LayerPolicy

> 状态：**已实现**（2026-11-17）。`@taicode/common-base/app` 现在是「Module 依赖图 + 分层策略」的执行器；
> server runtime 已迁移，web 暂停并保持原 `ServiceRegistry`。
> 关联：`../create-server/proposals/N3-runtime-http-split.md`、`../create-server/proposals/N4-boot-shared-kernel.md`。

---

## 0. 决策摘要

1. **app 是模块图执行器，不是 DI 容器**：模块之间的依赖是显式 Module 引用，不是 token / `get`。
2. **每个模块自己拥有 lifecycle**：`init` / `clean` / `dispose` 挂在 `ModuleInstance` 上，不共享层生命周期。
3. **分层由 LayerPolicy 约束**：`dependsOn` 规定「哪层能依赖哪层」，`inputs` 规定「哪层能看哪些输入」（base 只预置 `log`）。
4. **装配在定义期固定**：`defineApp(layers, modules)` 之后拓扑与规则不可变；`planApp(app)` 可在 start 前拿到批次结构。
5. **按依赖层级分批**：无依赖模块同批并行初始化；依赖全部 ready 后才进入下一批，数组顺序只做同层 tie-break。
6. **没有 `beforeXxx` / 外挂资源**：定时器、连接、订阅都是某个 Module 的 lifecycle。

---

## 1. 目标与非目标

### 目标

- 一套可复用的模块生命周期执行器：server / worker / CLI / web 共用。
- 类型级 + 运行期双重校验：
  - 依赖的 module 必须存在；
  - 依赖的 layer 必须符合策略；
  - 该层能看到的输入（`log` 及 adapter 声明的输入）在类型上存在、否则不存在；
  - 无环。
- 每个模块独立构造、独立释放，支持 service 聚合 service。
- 零环境依赖：base/app 不 import Node / React / MobX / Fastify。

### 非目标

- 不是 DI 容器：没有装饰器、反射、token 注册表、自动注入。
- 不是插件发现系统：没有目录扫描、没有隐式模块。
- 不提供 `beforeDispose` 这类生命周期特例。
- 不做运行期动态加模块：图在 `defineApp` 时冻结。

---

## 2. Module 接口

```ts
interface Module<
  Layers extends LayerPolicy,
  Layer extends keyof Layers & string,
  Name extends string,
  Value,
  Deps extends readonly AnyModule[] = readonly [],
> {
  readonly layer: Layer
  readonly name: Name
  readonly dependencies: Deps
  readonly setup: (ctx: ModuleContext<Layers, Layer, Deps>) =>
    ModuleInstance<Value> | Promise<ModuleInstance<Value>>
}

interface ModuleInstance<Value> {
  readonly value: Value
  init?(): void | Promise<void>
  clean?(): void | Promise<void>
  dispose?(): void | Promise<void>
  classifyError?(error: unknown): ClassifiedError | null   // UserError | SystemError
}

interface ModuleContext<Layers extends LayerPolicy, Layer extends keyof Layers & string, Deps extends readonly AnyModule[]> {
  readonly deps: DepsView<Deps>   // 只含显式声明的依赖
  // 只有当 layer policy 的 inputs 包含时才存在；base 预置 log，adapter 可声明更多：
  readonly log?: AppLogger
}
```

要点：

- `setup` 是唯一的构造入口；`init/clean/dispose` 闭包引用 `setup` 内的局部变量（db、timer、cache）。
- `deps` 的 key 来自依赖 Module 的 `name`，类型由 `Value` 推导。
- `classifyError` 让 stores 这类模块把错误分类器交给响应层；start 按模块名收集。返回值只能是
  `UserError` / `SystemError`（`ClassifiedError`）或 `null`，分类器不返回字符串 / 普通 `Error`。
- 模块定义处不传 layer 策略：adapter 用 `bindLayers(layers)` 绑定出 `defineModule(layer, definition)` /
  `defineValueModule(layer, definition)`，ctx 的 `deps` / `inputs` 由绑定时的那份策略推导。
- 整个 app 只有一个地方持有策略：`defineApp(layers, modules)`。装配校验（未知层、依赖越层、重名、环）
  也在那里统一执行。

---

## 3. LayerPolicy

```ts
interface LayerRule {
  readonly dependsOn: readonly string[]   // 本层允许依赖哪些层；含自身 = 允许同层聚合
  readonly inputs: readonly string[]      // 本层 setup 能拿到哪些输入；base 预置 'log'
}

// server 自己声明的分层，见 packages/server/source/core/runtime/layers.ts
export const serverLayers = defineLayers({
  env:     { dependsOn: [],                                       inputs: [] },
  store:   { dependsOn: ['env'],                                  inputs: ['log'] },
  config:  { dependsOn: ['env', 'store'],                         inputs: ['log'] },
  client:  { dependsOn: ['store', 'config'],                      inputs: ['log'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})
```

- **base 不内置任何分层**：`defineLayers` 只是校验工具，层名、层数、规则都由 adapter 决定。
- **server 标准层**：env → store → config → client → service；service 允许依赖 service（聚合）。
- **web 暂停**：web 仍用原 `ServiceRegistry`，恢复时自带 `webLayers`（无 store，MobX state 属于 service）。
- **`env` 是普通 Module，不是 app 输入**：`env` 层 `inputs` 为空，它的值由入口结算后通过 `defineValueModule` 登记；
  store / config 用 `dependencies: [env]` 显式声明即可消费，client / service 即使拿到引用也会被类型层拒绝（`env` 不在它们的 `dependsOn` 里）。
- 输入仍由 policy 控制：`inputs` 里没有的 key，`ctx` 上就不存在。自定义输入用 `defineLayers<{ app: AppInfo }>()` 声明，
  启动时通过 `start(app, { log, inputs: { app } })` 提供。
- 未来新增层只需往 policy 加一条，Module 接口和执行器不变。

### 命名约定

层名同时承担「这是哪类模块」与「它能依赖谁」，因此只有两个概念：

| 概念 | 含义 | 例子 |
|---|---|---|
| `layer` | 模块类型 + 依赖约束 | `store`、`service`、`fastify:router`、`react:page` |
| `name` | 实例标识，全局唯一，`deps` 的 key | `database`、`accountService`、`signinPage` |

- **适配器层**用 `<tech>` 或 `<tech>:<role>` 命名：`fastify`、`fastify:plugin`、`fastify:router`、
  `react:app`、`react:router`、`react:page`。冒号读作「宿主 + 在宿主里的角色」。
- **领域层**用普通名词：`env` / `store` / `config` / `client` / `service`。
- 目录名与层名**不要求一一相等**：功能的 `view/` 目录放 `react:page` 模块是允许的。
- **单例不是 layer 能表达的**：`fastify` / `react:app` 是否唯一，需要时在装配校验里按 layer 计数，
  或用测试约束；不要为它新增概念。

---

## 4. 定义与启动

```ts
// packages/server/source/core/runtime/layers.ts —— 策略只在这里绑一次
export const { defineModule, defineValueModule } = bindLayers(serverLayers)

// env 由入口结算（需要读 process.env / 测试快照），再登记成值模块
const env = defineValueModule('env', {
  name: 'env',
  dependencies: [],
  value: resolvedEnv,
})

const database = defineModule('store', {
  name: 'database',
  dependencies: [env],
  setup: ({ deps }) => {
    const db = new PrismaClient(deps.env.databaseUrl)
    return {
      value: db,
      init: () => db.$connect(),
      clean: () => truncateAll(db),
      dispose: () => db.$disconnect(),
      classifyError: error => isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null,
    }
  },
})

const config = defineModule('config', {
  name: 'config',
  dependencies: [env, database],
  setup: ({ log, deps }) => {
    const access = createConfigAccess()
    let timer
    const load = async () => provideConfig(access, await loadConfig(deps.env, deps.database))
    return {
      value: access.view,
      init: async () => {
        await load()
        timer = setInterval(load, 60_000)
      },
      dispose: () => clearInterval(timer),
    }
  },
})

const upstream = defineModule('client', {
  name: 'upstream',
  dependencies: [config],
  setup: ({ deps, log }) => {
    const http = createHttpClient({ baseUrl: deps.config.upstream.baseUrl, log })
    return { value: http, dispose: () => http.close() }
  },
})

const user = defineModule('service', {
  name: 'user',
  dependencies: [database, config, upstream],
  setup: ({ deps, log }) => ({ value: createUserService({ ...deps, log }) }),
})

const billing = defineModule('service', {
  name: 'billing',
  dependencies: [user, upstream],
  setup: ({ deps, log }) => ({ value: createBillingService({ ...deps, log }) }),
})

const app = defineApp(serverLayers, [env, database, config, upstream, user, billing])

// 可在 start 前检查批次：level 0 是 env，之后依次是 database / config / upstream / user / billing
const plan = planApp(app)
const handle = await start(app, { log })

handle.values.env
handle.values.user
handle.values.billing
await handle.clean()
await handle.dispose()
```

要点：

- `env` 是**值模块**：`setup` 只返回 `{ value }`，不读环境、不持有资源；
  因此测试装配可以给每个用例传不同快照，彼此隔离（server 的 `prepareTestDatabase()` 正是这样做的）。
- `deps.env` 的类型是 `AppEnv<Env>`，由依赖的 `env` 模块的 `Value` 推导；client / service 拿不到它，因为 `env` 不在它们的 `dependsOn` 里。
- `start` 的第二个参数只承载**输入**（`log` 与自定义 inputs），不再是「全局环境」。
- 解构导出的工厂在开启 `declaration` 的包里需要标注类型（TS2742）：
  `const factories: BoundModuleFactories<typeof serverLayers.rules, { readonly log: AppLogger }> = bindLayers(serverLayers)`。

---

## 5. 执行语义：按依赖层级分批，批内并行

```
1. defineApp / planApp：
   校验名字唯一 / 依赖存在 / layer 规则 / 无环；
   计算 levels：level 0 = 无依赖模块，level n = 所有依赖都在更早 level 的模块。
2. start：
   for level of levels:
     同一 level 的模块互相无依赖 → 并行 setup + init
     记录 value、收集 classifyError
   下一 level 必须等上一 level 的全部 init 完成
3. clean：level 顺序，level 内声明序
4. dispose：level 逆序，level 内逆序
```

- **没有依赖的模块就是第一批**，不需要等待任何东西；它们同时初始化。
- 某个模块依赖的模块全部 init 完成后，它才会进入下一批；批次是依赖图的分层，不是人为阶段。
- `planApp(app)` 只做校验和分层，返回 `{ levels }`，不执行任何 setup/init；可以在 start 前检查结构。
- 同一批内 `setup` / `init` 用 `Promise.allSettled`：一个失败不会中断同批其它模块的执行，但整批结束后会按已创建模块逆序 `dispose`，然后拒绝。
- `dispose` 单条失败只 `log.error`，不阻断后续。
- `start` 返回 `{ values, classifiers, clean, dispose }`；`values` 的 key 是模块名。

---

## 6. 类型级与运行期校验

**类型级（定义期）**

- `defineModule` 根据 `layer` 和 policy 决定 `ctx` 是否有 `log`（及自定义输入）；service 读 `ctx.log` 只在 policy 声明了 `log` 时可用。
- `defineApp` 检查每个模块的依赖层是否在 `layers[layer].dependsOn` 里；client 依赖 service 是编译错误。

**运行期（启动期）**

- 同样的规则再检查一次，防止 `as any` / 外部模块绕过类型。
- 额外检查：名字重复、依赖缺失、循环依赖（报错带环路径）。

---

## 7. 分层与输入

- base **不内置**任何层或环境概念；`defineLayers` 只负责把规则变成类型。
- server：env / store / config / client / service，定义在同包 `runtime/layers.ts`。
- web：暂停；恢复时自行声明 `webLayers`（client / service / react:page / react:router / react:app）。
- 其他进程（worker / CLI）直接 `defineLayers({...})`，不需要改 app。
- 输入由 adapter 决定：base 只预置 `log`；额外输入通过 `defineLayers<{ app: AppInfo }>()` 声明，
  并以 `start(app, { log, inputs: { app } })` 提供。未声明该输入的层，`ctx` 上不存在对应字段。

---

## 8. 与 server 的映射

| 模块 | layer | deps | 说明 |
|---|---|---|---|
| `env` | `env` | `[]` | 值模块，value = 入口结算的 `AppEnv<Env>` 快照 |
| `stores` | `store` | `[env]` | 实例生命周期按 unit 展开 |
| `config` | `config` | `[env, stores]` | `init` 启动刷新定时器 |
| `clients` | `client` | `[stores, config]` | 实例生命周期按 unit 展开 |
| `services` | `service` | `[stores, config, clients]` | 实例生命周期按 unit 展开 |

server runtime 的 `RuntimeBootContext` 持有 `graph` 与 `handle`；`initRuntimeSlots` 调 `start`，
`cleanRuntimeSlots` / `buildShutdownFlow` 调 `handle.clean()` / `handle.dispose()`。

---

## 9. 待决问题

1. **可选模块**：当前数组即全集；需要可选时，要么组合不同的 arrays，要么让 value 为 `T | undefined` 由依赖方处理。不引入隐式 optional。
2. **同层聚合的推荐规范**：policy 允许 service → service，但建议只聚合少量基础 service，避免把 services 当全局变量。
3. **env 的形态**：base 不认识 env；server 把入口结算的 `AppEnv<Env>` 登记为值模块，
   因此「谁能看到 env」完全由 `serverLayers.dependsOn` 决定，而不是 app 开关。
4. **classifyError 的收集范围**：当前按模块名返回；如果未来需要「按错误域排序」，再扩展。
5. **web 恢复**：web 仍使用原 `ServiceRegistry`；恢复时声明自己的层，不恢复旧 adapter。

---

## 10. 与其它设计的关系

- **N3**：server runtime / api 分层不变；旧的 stage builder 已删除，start 使用 Module 图。
- **N4**：web 迁移历史保留；旧 `BootScope` / `fromClass` 已删除，web 暂停。
- **依赖约束工具**：建议配合 dependency-cruiser / ESLint boundaries，对 module 文件做 import 层约束；
  类型系统已经约束 `ctx` 与 `dependencies`，但跨文件的直接 import 仍需要工具兜底。

---

## 11. 使用文档

- [`usage-server.md`](./usage-server.md)：server 的标准写法——槽位映射、按功能分目录、服务 / 路由 / 存储、测试。
- [`usage-web.md`](./usage-web.md)：web 的目标写法——`client` / `service` / `react:page` /
  `react:router` / `react:app`，view 也是 Module，功能目录下按职责分子目录；含 `ServiceRegistry` 迁移步骤。
