# Store 预置数据：`seeds` + `defineStoreSeed`（T4）

> 前置：`design.md` §4.8、`T1-test-support-gaps.md`、`T3-test-client.md`。
> 状态：**已实现**（`source/core/store-seed.ts`、`source/core/boot/seeds.ts`；测试 `source/core/store-seed.test.ts`）。
> 结论：预置数据是独立声明的 **seed 模块**（`defineStoreSeed<StoreValue>({ name, environments, deps, load, clean? })`），
> 列进 **store 自己**的 `seeds` 数组；`deps` 是其它 seed 的 `name`，可跨 store，用来表达
> 「等别的数据先加载」。`defineServer` 不再有 `testdata` 槽位，也没有目录扫描。

---

## 0. 现状

预置数据只有一条路径：

- **定义**：`defineStoreSeed<StoreValue>({ name, environments, deps, load, clean? })` 声明 seed 模块，再列进 `defineStore({ …, seeds: [seedModule] })`；
- **装载**：`core/boot/seeds.ts` 的 `runSeeds(registry)`；
- **入口**：`startServer` / `createTestServer` / `reprovision()`；入口只执行 `environments` 匹配当前 `ENV` 的 seed；
- **复位**：`TestServer.reset()` 先逆序调用 seed 的 `clean`，再重放 seeds。

没有 `defineTestData`、没有 `defineServer({ testdata })`、没有 `packages/server/testdata/` 目录约定。

---

## 1. 形态：store 的 `seeds`

```ts
// seeds/baseline.ts —— seed 是独立模块，可以放在单独文件、被复用
export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-todos',
  environments: ['development', 'production', 'test'],
  load(value) {
    value.todos.set('seed-milk', { … })
  },
  clean(value) {
    // 软复位时按 seed 逆序执行：只回滚本 seed 写下的标记
    value.todos.delete('seed-milk')
  },
})

// 开发演示数据独立模块，不能和基础数据按 env 混装
export const developmentTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'development-todos',
  environments: ['development'],
  load(value) { value.todos.set('seed-dev', { … }) },
  clean(value) { value.todos.delete('seed-dev') },
})

export const baselineDocsSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-docs',
  environments: ['development', 'production', 'test'],
  deps: ['baseline-todos'],   // 等 baseline-todos 先装载
  load(value) { … },
})

// units/memory-store.ts —— 与 stores / configs / services 同一写法：声明单元，再列进数组
export const memoryStore = defineStore({
  name: 'memory',
  create: (ctx) => createMemoryStore(ctx.env),
  seeds: [baselineTodosSeed, developmentTodosSeed, baselineDocsSeed],
})
```

### 1.1 为什么是 store 的配置，不是 `defineServer` 的槽位

| 理由 | 说明 |
|---|---|
| 所有权正确 | 种子写的是某一个 store 的数据；放在服务级槽位会让「谁的数据」变成一段约定 |
| 开发也要 | `pnpm dev` 起来就该有基线数据；只放在测试入口或叫 `testdata`，开发环境要么没有数据、要么另写一份 |
| 类型直接 | seed 模块用 `defineStoreSeed<Value>` 声明 store 值类型（或标注 `load` 的第一个参数），`load(value)` 自带类型；不需要 `typeof server`，也不会因为 seed 在数组里而把 store 的 `Value` 推断带偏 |
| 生命周期成对 | seed 的 `clean` 按自己写下的标记精确回滚；`load` / `clean` 成对写在 seed 模块里，软复位语义完整。整体清空（连运行期 / 手工数据）由 store 的 `clean` 承担，见 §1.4 |

### 1.2 为什么 `seeds` 是数组，元素是 `defineStoreSeed(...)` 模块

与其余槽位同构：先声明单元，再列进数组。数组位置就是默认执行序，读起来最短；seed 模块可以
放在单独文件、被多个 store 引用，也能像其它单元一样在定义期完成校验。

泛型函数的类型参数不会从数组元素的上下文反推，所以 seed 模块自己写
`defineStoreSeed<StoreValue>({ … })`（或者直接标注 `load` 的参数，由它反推）。
`StoreDefinition.seeds` 的元素类型写成 `StoreSeedUnit<NoInfer<Value>, NoInfer<Env>>`：把 seed
单元排除在 `defineStore` 的泛型推断之外，`Value` / `Env` 仍然只由 `create` 决定。

回调形态（`seeds: (store) => [...]`）已否决：它没有名字、无法被 `deps` 引用，也无法单独复用。

### 1.3 API

```ts
export function defineStoreSeed<Value = unknown, Env = object>(
  definition: StoreSeedDefinition<Value, Env>,
): StoreSeedUnit<Value, Env>

export interface StoreSeedDefinition<Value, Env = object> {
  readonly name: string
  readonly environments: readonly SeedEnvironment[]  // development / production / test
  readonly deps?: readonly string[]   // 其它 seed 的 name，可跨 store
  load(store: Value, ctx: StoreSeedContext<Env>): void | Promise<void>
  /** 软复位时逆序调用，只回滚本 seed 写下的标记；不写就不清（硬复位见 store.clean） */
  clean?(store: Value, ctx: StoreSeedContext<Env>): void | Promise<void>
}

export interface StoreSeedContext<Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
}

/** 只带 `kind` / `name` 的值对象；定义收在 WeakMap 里 */
export interface StoreSeedUnit<Value = unknown, Env = object> {
  readonly kind: 'store-seed'
  readonly name: string
  readonly value?: Value   // 仅类型载体
  readonly env?: Env       // 仅类型载体
}
```

`defineStoreSeed` 在**定义期**校验：

1. `name` 非空；
2. `load` 是函数；
3. `clean` 若存在必须是函数；
4. `deps` 若是数组则每项非空，且不能依赖自己；
5. 校验后把定义收进 WeakMap、产物冻结；编译产物 `CompiledStoreSeedDefinition` 留在内部。

`defineStore` 另外校验 `seeds` 必须是数组；数组里出现不是 `defineStoreSeed` 产出的对象，
装配期直接报错。

**`load` 的范围**：只拿**自己的 store 值**与 `{ env, log }`。不拿其它 store / config / client /
service，也不给 `app`：

- 要写别的 store 的数据，就把那个 seed 放到那个 store 上；
- 种子之间需要共享的常量走普通模块 import；
- `app.inject()` 等于用业务链路造数据，失败语义、顺序、耗时都会失控，基线不再确定。

`env` 的类型由 store 的 `Env` 泛型给出，可以按环境分支（`development` 多几条、`test` 保持确定）。

**`clean` 的范围与顺序**：与 `load` 同一个签名、同一份上下文。`reset()` / `reprovision()`
按 seed 执行序**逆序**调用它（后装载的先清理，依赖方先于被依赖方）。

- 此时 store 的数据还在，seed 必须按自己写下的标记精确回滚（只删 `seed-*` 这几行）；
- **不写 `clean` 就不清**：软复位会留下该 seed 的数据；整体清空是 store 的 `clean`（§1.4）；
- 写了就必须和 `load` 对称、可重复执行（清两次不报错）；
- 硬复位（`reset({ full: true })` / `reprovision()`）先整体清空 store，再跳过这些 store 的
  seed `clean`——数据已经没了，按标记回滚只会踩空。

### 1.4 `store.clean`：整体清空的落点

seed 只知道自己写了什么，不知道库里还有哪些数据。硬复位需要「把这个 store 的数据全部清掉」，
这只有 store 自己知道：表、collection、key 前缀、内存结构都是它的介质。

```ts
export const memoryStore = defineStore({
  name: 'memory',
  create: () => createMemoryStore(),
  seeds: [baselineTodosSeed],
  clean: (store) => store.todos.clear(),   // 结构与连接保留；实例继续可用
})
```

- 调用时机只有硬复位：`reset({ full: true })` 与 `reprovision()`；按 store **声明序**执行；
- 范围是「本 store 拥有的全部数据」：seed + 运行期 + 手工写入 + 内存态；
- **不能与同库并行测试同时使用**：它会清掉其它文件正在用的数据；软复位（seed `clean`）才是并行安全的；
- 省略时硬复位跳过该 store，它的 seed 仍按标记回滚；失败直接抛，后续 store 不再清理。

---

## 2. 执行顺序与时机

### 2.1 `deps` 决定跨 seed 顺序

默认顺序是「store 声明序 → 每个 store 的 `seeds` 数组序」。`deps` 按 seed 的 `name` 引用，
**全局唯一**，可以跨 store，只影响执行顺序、不注入任何数据。

装配期由 `resolveSeedOrder(definition)` 一次性校验并排出稳定拓扑序：

| 检查 | 报错 |
|---|---|
| `name` 是否在整份定义里唯一 | `重复的 name` |
| `deps` 指向的 seed 是否存在 | `依赖的 seed "missing" 不在本次定义里` |
| 是否存在环 | `循环依赖` |

顺序稳定：同一层依赖按 store 声明序、数组序决定，不依赖对象键序或文件名。

### 2.2 装配时机

```
… → services → plugins → routes → onClose → ready()
   → runSeeds()   ← 只执行 environments 包含当前 ENV 的 seed（production 也装载基础数据）
   → readyTasks
   → 就绪日志 → listen(+ signal)
```

放在 `readyTasks` 之前：权限目录自注册等 `onReady` 任务依赖 seed 写入的基础角色 / 数据；
放在就绪日志之前：日志一旦打出 ready，数据就必须已经在了。

| 入口 | 是否装载 | 为什么 |
|---|---|---|
| `startServer` | 是（按 `environments` 过滤） | dev / 生产都只执行自己环境的基础数据；生产不跑 `clean` |
| `createTestServer` / `reprovision()` | 是 | 入口的闸门已经保证可清理；重新装配天然重新装载 |
| `buildApp`（T3） | 是（同一规则：按 `environments` 过滤） | 同一 ENV 下 `buildApp` 与 `startServer` 必须装配出同样的基线 |
| `generateOpenApi` | 否 | 它不构造任何单元，也不执行插件；store 模块只被 import |

### 2.3 `reset()` 回到基线

软复位（默认）：

```
闸门 → cleanSeeds()（seed 逆序，各自回滚自己写下的数据）
     → 重放 store seeds    ← 预置数据是基线的一部分
     → 重放 readyTasks
     → 重跑 configs（整条 reset 只在这里刷新一次）
```

硬复位（`reset({ full: true })` / `reprovision()`）：

```
闸门 → cleanStores()（store 声明序，整体清空声明了 clean 的 store）
     → cleanSeeds({ skipStores })（跳过已整体清空的 store 的 seed）
     → 重放 store seeds
     → 重放 readyTasks
     → 重跑 configs（reset 专用；reprovision 重新装配时自然重放）
```

软复位只对写了 `clean` 的 seed 成立：没写就留下残留，手工 / 运行期数据也不会消失。要把
一个 store 完全拨回原样，就声明 `store.clean` 并走硬复位——它清的范围是 store 拥有的全部
数据，代价是不能与同库并行。两种复位都回到**装配后的基线**，不是空库。

**它不是 `beforeEach` 的默认动作**：reset 的每一步都是真实 IO。测试应文件级装配一次
（`beforeAll`），用例靠唯一数据隔离；只有断言基线 / 全局数据的用例才调用 `reset()`，
`reprovision()` 只留给确实要清内存态的用例。

### 2.4 失败、幂等与 config 刷新

- **失败冒泡**：任一 `load` 抛错即整个入口失败（启动失败 / `createTestServer` reject），后续
  seed 不再执行。不做半滚——`load` 是任意代码，记不准已经写了哪些。
- **`clean` 失败同样冒泡**：`reset()` / `reprovision()` reject，后续 store / seed 的 `clean`
  都不再执行。清理是基线的一部分，吞掉错误只会让下一次用例踩在不确定的数据上。
- **必须幂等**：development 每次启动都会重跑且**不会先清空数据**；契约按这个最严情况写
  （upsert / 先删后写）。测试里因为先 `cleanSeeds()` 所以看起来无所谓，但不能依赖它。
- **装载后刷新 configs**：`runSeeds` 返回「是否有 seed 被装载」，装配入口在有 seed 时刷新
  一次，让写配置源（如 `SystemConfig` 表）的预置数据在同一次装配内生效；`reset()` 在重放后
  无论有没有 seed 都刷新一次（整条路径只刷新一次）。手动刷新路径把错误抛给调用方，所以
  刷新失败同样让入口失败；只有定时刷新那条路径才保留上一份。

---

## 3. 示例

### 3.1 demo 的 store seeds

```ts
// packages/server/demo/seeds/baseline-todos.ts
export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-todos',
  environments: ['development', 'production', 'test'],
  load(value) {
    const createdAt = '2026-01-01T00:00:00.000Z'
    value.todos.set('seed-milk', { id: 'seed-milk', title: '买牛奶', done: false, createdAt })
    value.todos.set('seed-docs', { id: 'seed-docs', title: '写文档', done: true, createdAt })
  },
  clean(value) {
    value.todos.delete('seed-milk')
    value.todos.delete('seed-docs')
  },
})

export const developmentTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'development-todos',
  environments: ['development'],
  load(value) {
    value.todos.set('seed-dev', { id: 'seed-dev', title: '开发环境专属待办', done: false, createdAt: '2026-01-01T00:00:00.000Z' })
  },
  clean(value) { value.todos.delete('seed-dev') },
})

// packages/server/demo/units/memory-store.ts
export const memoryStore = defineStore({
  name: 'memory',
  create(ctx): MemoryStore {
    return { connected: false, todos: new Map<string, Todo>() }
  },
  init(store) { store.connected = true },
  dispose(store) { store.connected = false },
  seeds: [baselineTodosSeed, developmentTodosSeed],
  clean: (store) => store.todos.clear(),   // 硬复位：整体清空（连接与结构不动）
})
```

### 3.2 测试与开发

```ts
const ts = await createTestServer(server)

// 测试从基线开始，不需要每个用例自己造数据
expect(ts.services.todo.list().map((todo) => todo.title)).toEqual(['买牛奶', '写文档'])

// 软复位：seed 只回滚自己写下的 2 条基线，用例自己加的数据保留
ts.services.todo.add('临时数据')
await ts.reset()
expect(ts.services.todo.list()).toHaveLength(3)   // 2 条基线被重新装载 + 用例自己的 1 条

// 硬复位：store.clean 整体清空，手工数据一并消失
await ts.reset({ full: true })
expect(ts.services.todo.list()).toHaveLength(2)   // 只剩重新装载的基线
```

`TestServer` 不新增字段：seed 属于定义，测试侧看到的只是「装配完就有数据」。

---

## 4. 与旧设计对账

| 旧口径 | 处置 |
|---|---|
| `packages/server/testdata/` 目录 + 扩展名扫描 + `_` 前缀 | **撤销**：显式 `seeds` 数组，不读 cwd |
| `dependsOn` + 文件名拓扑序 | **撤销**：`deps: [seedName]` 只排 seed 顺序，不注入数据 |
| `defineTestData<typeof server>` | **撤销**：`defineStoreSeed<StoreValue>` 让 `load` 拿到 store 类型，不需要 `typeof server` |
| `defineServer({ testdata: [...] })` 服务级槽位 | **撤销**：数据属于 store；开发与测试都从 store 定义装载 |
| `ctx` 由 `uses` 推出，四层视图可用 | **收窄**：`load(value, { env, log })` / `clean(value, { env, log })` 只给本 store 的值 |
| `cleanup` / `cleanupTestData` 钩子名 | **改成** seed 的可选 `clean`：与其它单元同名叫 `clean`，由 `cleanSeeds()` 统一逆序调用 |
| `runTestData()` / `core/boot/testdata.ts` | **改名**：`runSeeds()` / `core/boot/seeds.ts` |
| `TestData*` 类型不对外导出 | **保留**：只导出 `defineStoreSeed` 及其定义类型；`CompiledStoreSeedDefinition` 留在内部 |
| `reset()` 重放预置数据 | **保留**：重放 store seeds（§2.3） |

---

## 5. 明确不做

| 项 | 理由 |
|---|---|
| `defineServer({ testdata })` 服务级槽位 | 数据属于 store；服务级会让开发环境与测试环境各自找入口 |
| 目录发现 / glob / cwd 约定 | 显式 `seeds` 已经够短；隐式发现是定义层唯一的全局副作用 |
| 数组位置之外的第二套顺序开关 | `deps` 已经表达依赖；数组序继续表达默认顺序 |
| `load` 注入其它 store / config / client / service | seed 只写自己的 store；跨 store 的数据放到那个 store 上 |
| `ctx.app` / `ctx.inject` | 预置数据走 store，不走 HTTP，避免耦合路由契约 |
| 按用例选择 / 跳过某几个 seed、`SKIP_SEEDS` 之类开关 | 基线是「装配的一部分」，不是 per-test 参数；环境闸门已经表达全部意图 |
| seed 的 `init` / `dispose` 生命周期 | 预置数据只有 `load` / `clean` 两个时点；`init` / `dispose` 是单元自己的阶段 |
| `TestServer.seeds` 字段 | 装配期中间产物；暴露出去等于把「我该自己编排装载」变成公开契约 |

---

## 6. 验收

**定义期**

1. `defineStoreSeed` 校验 `name` / `load` / `clean` / `deps`，产物冻结；缺 `load` → 调用时报错。
2. `seeds` 不是数组 → `defineStore` 调用时报错；数组里放非 `defineStoreSeed` 产物 → 装配期报错。

**装配期**

3. `name` 重复、`deps` 缺失、`deps` 成环 → `createTestServer` reject。

**运行期**

4. 多个 seed 按数组序执行；`load` 拿到本 store 的值与 `env` / `log`。
5. `deps` 优先于数组序，并可跨 store。
6. 某个 `load` 抛错 → 整个入口失败，后续 seed 不再执行。
7. `reset()` 逆序调用 seed 的 `clean`；`reset({ full: true })` 先按 store 声明序调用 `store.clean`，
   并跳过已整体清空的 store 的 seed `clean`；任意 `clean` 失败即中止，后续单元不再清理。
8. 软复位后声明了 `clean` 的 seed 回到基线；未声明 `clean` 的种子数据与用例手工写入的行都残留。
9. 硬复位后声明了 `store.clean` 的 store 连手工 / 运行期数据一起清空；未声明 `store.clean` 的
   store 仍按 seed 标记回滚。
10. `reprovision()` 走硬复位再重新装配：`store.clean` / seed `clean` 只执行一次、新实例看到基线、
    `load` 执行了第二次。
11. 装载后 configs 已重跑（seed 写数据 → 同一次装配内读到新值）。
12. 没有 `seeds` 时行为完全不变（既有测试原样通过）。

**环境**

13. `ENV=production` 下 `startServer` 跳过 `test` / `development` seed，执行 `production` seed。
14. `createTestServer` 在不可清理环境下仍按既有闸门拒绝（与 seeds 无关，回归）。

**文档**

15. `design.md` §4.8 按本文改写；`T3-test-client.md` §2.1 装配步序写 `runSeeds`。

---

## 7. 落地顺序（每步独立可提交）

| 步 | 内容 | 波及 |
|---|---|---|
| 1 | `defineStoreSeed` + `StoreSeedUnit` + `StoreDefinition.seeds` + 定义期校验（含 `clean`） | 新 `core/store-seed.ts`、`core/units.ts`、`core/index.ts` |
| 2 | `resolveSeedOrder` + `runSeeds(registry)`，接进装配与 `startServer` / `createTestServer` | `core/store-seed.ts`、新 `core/boot/seeds.ts`、`core/boot/modules.ts`、`core/entries.ts`、`core/test-support/test-server.ts` |
| 3 | `cleanSeeds(registry, { skipStores })` + `cleanStores(registry)`；`reset({ full })` / `reprovision()` 按软 / 硬口径清理再重放；补 `store-seed.test.ts` | `core/boot/seeds.ts`、`core/boot/modules.ts`、`core/test-support/test-server.ts`、测试 |
| 4 | demo 把基线搬成 `seeds/baseline-todos.ts`，列进 `memory-store.ts` 的 `seeds`，删除 `demo/testdata/` | `demo/` |
| 5 | 文档同步：§4.8 改写、T3 §2.1 步序、T1 入口表 | 设计文档 |
