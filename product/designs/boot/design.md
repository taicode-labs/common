# base/boot：Module 图 + LayerPolicy

> 状态：**已实现**（2026-11-17）。`@taicode/common-base/boot` 现在是「Module 依赖图 + 分层策略」的执行器；
> server runtime 已迁移，web 暂停并保持原 `ServiceRegistry`。
> 关联：`../create-server/proposals/N3-runtime-http-split.md`、`../create-server/proposals/N4-boot-shared-kernel.md`。

---

## 0. 决策摘要

1. **boot 是模块图执行器，不是 DI 容器**：模块之间的依赖是显式 Module 引用，不是 token / `get`。
2. **每个模块自己拥有 lifecycle**：`init` / `clean` / `dispose` 挂在 `ModuleInstance` 上，不共享层生命周期。
3. **分层由 LayerPolicy 约束**：`dependsOn` 规定「哪层能依赖哪层」，`inputs` 规定「哪层能看 env/log」。
4. **装配在定义期固定**：`defineCore(layers, modules)` 之后拓扑与规则不可变。
5. **boot 自动拓扑排序**：执行顺序由依赖图决定，数组顺序只做同层 tie-break。
6. **没有 `beforeXxx` / 外挂资源**：定时器、连接、订阅都是某个 Module 的 lifecycle。

---

## 1. 目标与非目标

### 目标

- 一套可复用的模块生命周期执行器：server / worker / CLI / web 共用。
- 类型级 + 运行期双重校验：
  - 依赖的 module 必须存在；
  - 依赖的 layer 必须符合策略；
  - 该层能看到的输入（env/log）在类型上存在、否则不存在；
  - 无环。
- 每个模块独立构造、独立释放，支持 service 聚合 service。
- 零环境依赖：base/boot 不 import Node / React / MobX / Fastify。

### 非目标

- 不是 DI 容器：没有装饰器、反射、token 注册表、自动注入。
- 不是插件发现系统：没有目录扫描、没有隐式模块。
- 不提供 `beforeDispose` 这类生命周期特例。
- 不做运行期动态加模块：图在 `defineCore` 时冻结。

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
  classifyError?(error: unknown): unknown | null
}

interface ModuleContext<Layers extends LayerPolicy, Layer extends keyof Layers & string, Deps extends readonly AnyModule[]> {
  readonly deps: DepsView<Deps>   // 只含显式声明的依赖
  // 只有当 layer policy 的 inputs 包含时才存在：
  readonly env?: BootEnv
  readonly log?: BootLogger
}
```

要点：

- `setup` 是唯一的构造入口；`init/clean/dispose` 闭包引用 `setup` 内的局部变量（db、timer、cache）。
- `deps` 的 key 来自依赖 Module 的 `name`，类型由 `Value` 推导。
- `classifyError` 让 stores 这类模块把错误分类器交给响应层；boot 按模块名收集。
- `defineModule(layers, layer, definition)` 负责类型化 ctx；`defineValueModule` 是无生命周期简写。

---

## 3. LayerPolicy

```ts
interface LayerRule {
  readonly dependsOn: readonly string[]        // 本层允许依赖哪些层；含自身 = 允许同层聚合
  readonly inputs: readonly ('env' | 'log')[] // 本层 setup 能拿到哪些输入
}

const serverLayers = defineLayers({
  store:   { dependsOn: [],                                  inputs: ['env', 'log'] },
  config:  { dependsOn: ['store'],                           inputs: ['env', 'log'] },
  client:  { dependsOn: ['store', 'config'],                 inputs: ['log'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})

const webLayers = defineLayers({
  config:  { dependsOn: [],                          inputs: ['env', 'log'] },
  client:  { dependsOn: ['config'],                  inputs: ['log'] },
  service: { dependsOn: ['config', 'client', 'service'], inputs: ['log'] },
})
```

- **server 标准层**：store → config → client → service；service 允许依赖 service（聚合）。
- **web 标准层**：config → client → service；无 store（MobX state 属于 service）。
- `env` 只对 store / config 可见；client / service 的 ctx 里没有 `env`。
- 未来新增层只需往 policy 加一条，Module 接口和执行器不变。

---

## 4. 定义与启动

```ts
const database = defineModule(serverLayers, 'store', {
  name: 'database',
  dependencies: [],
  setup: ({ env }) => {
    const db = new PrismaClient(...)
    return {
      value: db,
      init: () => db.$connect(),
      clean: () => truncateAll(db),
      dispose: () => db.$disconnect(),
      classifyError: error => isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null,
    }
  },
})

const config = defineModule(serverLayers, 'config', {
  name: 'config',
  dependencies: [database],
  setup: ({ env, log, deps }) => {
    const access = createConfigAccess()
    let timer
    const load = async () => provideConfig(access, await loadConfig(env, deps.database))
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

const upstream = defineModule(serverLayers, 'client', {
  name: 'upstream',
  dependencies: [config],
  setup: ({ deps, log }) => {
    const http = createHttpClient({ baseUrl: deps.config.upstream.baseUrl, log })
    return { value: http, dispose: () => http.close() }
  },
})

const user = defineModule(serverLayers, 'service', {
  name: 'user',
  dependencies: [database, config, upstream],
  setup: ({ deps, log }) => ({ value: createUserService({ ...deps, log }) }),
})

const billing = defineModule(serverLayers, 'service', {
  name: 'billing',
  dependencies: [user, upstream],
  setup: ({ deps, log }) => ({ value: createBillingService({ ...deps, log }) }),
})

const core = defineCore(serverLayers, [database, config, upstream, user, billing])
const handle = await boot(core, { env, log })

handle.values.user
handle.values.billing
await handle.clean()
await handle.dispose()
```

---

## 5. 执行语义

```
1. defineCore：校验名字唯一 / 依赖存在 / layer 规则 / 无环；冻结图。
2. boot：
   拓扑排序（同层按数组顺序 tie-break）
   → 逐个 setup（只拿 deps + 允许的 inputs）
   → 记录 value、收集 classifyError
   → init
3. clean：按拓扑序
4. dispose：按逆拓扑序
```

- `setup` / `init` 失败：按已初始化模块逆序 `dispose`，然后拒绝。
- `dispose` 单条失败只 `log.error`，不阻断后续。
- `boot` 返回 `{ values, classifiers, clean, dispose }`；`values` 的 key 是模块名。

---

## 6. 类型级与运行期校验

**类型级（定义期）**

- `defineModule` 根据 `layer` 和 policy 决定 `ctx` 是否有 `env/log`；service 读 `ctx.env` 是编译错误。
- `defineCore` 检查每个模块的依赖层是否在 `layers[layer].dependsOn` 里；client 依赖 service 是编译错误。

**运行期（启动期）**

- 同样的规则再检查一次，防止 `as any` / 外部模块绕过类型。
- 额外检查：名字重复、依赖缺失、循环依赖（报错带环路径）。

---

## 7. 内置策略

- `serverLayers`：store / config / client / service。
- `webLayers`：config / client / service。
- 其他进程（worker / CLI）可以自定义 `defineLayers({...})`；不需要改 boot。

---

## 8. 与 server 的映射

| 旧槽位 | Module |
|---|---|
| `stores` | layer `store`，deps `[]`；实例生命周期按 unit 展开 |
| `config` | layer `config`，deps `[stores]`；`init` 启动刷新定时器 |
| `clients` | layer `client`，deps `[stores, config]`；实例生命周期按 unit 展开 |
| `services` | layer `service`，deps `[stores, config, clients]`；实例生命周期按 unit 展开 |

server runtime 的 `RuntimeBootContext` 持有 `core` 与 `handle`；`initRuntimeSlots` 调 `boot`，
`cleanRuntimeSlots` / `buildShutdownFlow` 调 `handle.clean()` / `handle.dispose()`。

---

## 9. 待决问题

1. **可选模块**：当前数组即全集；需要可选时，要么组合不同的 arrays，要么让 value 为 `T | undefined` 由依赖方处理。不引入隐式 optional。
2. **同层聚合的推荐规范**：policy 允许 service → service，但建议只聚合少量基础 service，避免把 services 当全局变量。
3. **env 类型**：base 使用 `BootEnv = Record<string, string | undefined>`；server 在 adapter 内收窄为 `AppEnv<Env>`。
4. **classifyError 的收集范围**：当前按模块名返回；如果未来需要「按错误域排序」，再扩展。
5. **web 恢复**：web 仍使用原 `ServiceRegistry`；恢复时按 `webLayers` 重做，不恢复旧 boot adapter。

---

## 10. 与其它设计的关系

- **N3**：server runtime / api 分层不变；boot 从 stage builder 换成 Module 图。
- **N4**：web 迁移历史保留；旧 `BootScope` / `fromClass` 已删除，web 暂停。
- **依赖约束工具**：建议配合 dependency-cruiser / ESLint boundaries，对 module 文件做 import 层约束；
  类型系统已经约束 `ctx` 与 `dependencies`，但跨文件的直接 import 仍需要工具兜底。
