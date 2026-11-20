# 单 store / 单 service 测试（T5）

> 前置：`design.md` §7（测试支撑）、`T1-test-support-gaps.md`、`T4-store-seeds.md`。
> 状态：**提案**（helpers 尚未实现；`createTestServiceContext` 是旧架构的遗留名字，已不存在）。
> 结论：保留 `createTestServer` 作为**装配层**唯一入口；新增 `createTestStore` / `createTestService`
> 两个**单元层**入口——同一套 `create` / `init` 工厂，不走 env / DB 闸门、不发 HTTP，依赖由调用方
> 显式给值。

---

## 0. 问题

现在的测试能力只有 `createTestServer`：它证明的是「整份装配跑起来是对的」，适合路由、信封、
中间件、关闭序、seeds。但它不适合测**一个 store 的读写**或**一个 service 的业务分支**：

1. 每次都要过 `TEST_DATABASE_URL` / schema 闸门，哪怕被测单元根本不碰数据库；
2. 必须把无关的 config / client / service 一起装配；
3. 想替换一个依赖时，只能改组合，不能只给这一个依赖一个假值；
4. 业务分支（边界条件、错误路径）写在 API 测试里，失败时先怀疑路由/序列化，定位成本高。

结论：测试需要**两层**，而不是在一个入口上继续加参数。

| 层 | 入口 | 证明什么 | 代价 |
|---|---|---|---|
| 单元层 | `createTestStore` / `createTestService` | 这个单元的规则、状态变化、错误分支 | 毫秒级，无 env / DB / HTTP |
| 装配层 | `createTestServer` | 接线、路由、信封、中间件、seeds、关闭序 | 需要测试环境，慢一些 |

**两层用同一份 `create` / `init` / `clean` / `dispose`**，单元层只是「替调用方把 ctx 拼出来」，
不是第二套构造逻辑。测试里能绿的，装配层不会因为换了入口而变红。

---

## 1. API

```ts
// core/test-support/units.ts

export interface TestUnit<Value> {
  readonly value: Value
  /** 调用单元自己的 `clean(value)`（store / service 才有意义） */
  clean(): Promise<void>
  /** 调用单元自己的 `dispose(value)` */
  dispose(): Promise<void>
}

export interface TestStoreOptions<Env = object> {
  /** 覆盖 `ctx.env` 的字段（默认取当前 `process.env` 快照，不过闸门） */
  env?: Partial<AppEnv<Env>>
  /** 默认静默 logger；需要断言日志时传入 */
  log?: LoggerLike
}

/** 构造一个 store 实例（`create` + `init`） */
export function createTestStore<Name extends string, Value, Env = object>(
  unit: StoreUnit<Name, Value, Env>,
  options?: TestStoreOptions<Env>,
): Promise<TestUnit<Value>>

export interface TestServiceDeps {
  stores?: Record<string, unknown>
  configs?: Record<string, unknown>
  clients?: Record<string, unknown>
  services?: Record<string, unknown>
}

/** 构造一个 service 实例（`create` + `init`）；依赖必须全部显式给值 */
export function createTestService<Name extends string, Value>(
  unit: ServiceUnit<Name, Value>,
  deps: TestServiceDeps,
): Promise<TestUnit<Value>>
```

`TestServiceDeps` 的键在**运行期**按单元的 `uses` 校验：

- `uses` 里出现的单元没有对应值 → 当场抛错，点名 `stores.memory` / `configs.settings`；
- 给了 `uses` 之外的值 → 抛错（否则测试在测一个生产里拿不到的依赖）；
- 值不做拷贝，原样传给 `ctx`（与装配器一致）。

类型上不给 `Record<string, unknown>` 加魔法：`Value` 仍由单元推出，调用方拿到的就是
`create` 的返回类型。依赖视图的**精确键类型**需要单元在类型上携带 `Uses`；那是另一项
类型改造（`ModuleUnit` 增加只读 `uses?: Uses` 幻影字段），不阻塞本提案，先以运行期校验兜底。

---

## 2. 怎么用

### 2.1 单 store

```ts
import { memoryStore } from '../source/units/memory-store.js'
import { createTestStore } from '@taicode/common-server'

const { value, clean } = await createTestStore(memoryStore)

value.todos.set('t1', { … })
expect(value.todos.size).toBe(1)

await clean()            // 调 store 自己的 clean()
expect(value.todos.size).toBe(0)
```

- **默认不装载 seeds**：seeds 属于装配期（`T4`），依赖 `deps` 拓扑与其它 store；单元测试直接
  构造自己需要的状态，比「跑一遍种子再断言」更小、更明确。
- 需要固定 env 时：`createTestStore(dbStore, { env: { DATABASE_URL: '…' } })`。这一步**不过**
  测试库闸门——闸门保护的是「别连到生产库」，单元层默认不连任何东西；真连库的 store 测试
  应该走装配层。

### 2.2 单 service

```ts
const memory = await createTestStore(memoryStore)

const { value: todoService } = await createTestService(todoServiceUnit, {
  stores: { memory: memory.value },
  configs: { settings: { pageSize: 2 } },
})

await expect(todoService.add('')).rejects.toThrow(/标题不能为空/)
await todoService.add('买牛奶')
expect(memory.value.todos.size).toBe(1)
```

- **依赖是值，不是 mock 框架**：`configs.settings` 就是一个普通对象；store 可以是
  `createTestStore` 出来的真实实例，也可以是手写的 `{ todos: new Map() }`。框架不提供
  `vi.mock` 式的模块替换——替换模块会绕开 `uses` 声明。
- **同层 service 依赖必须自己给**：helper 只构造一个 service，不会递归构造它 `uses` 的其它
  service；要测编排，给那个 service 一个真实实例（先 `createTestService`）或一个手写值。
- `init` 在 `create` 之后调用一次；`dispose()` 由 handle 暴露，测试结束时调用（有定时器 /
  连接的服务必须调）。

### 2.3 该写哪一层

| 想验证 | 写在哪 |
|---|---|
| store 的写入 / 清理 / 并发行为 | `createTestStore` |
| service 的业务规则、错误分支、参数边界 | `createTestService` |
| 路由 schema、鉴权、响应信封、错误码映射 | `createTestServer` + `app.inject` |
| 装配顺序、seeds、`reset()` / `reprovision()` | `createTestServer` |
| 中间件 / 插件 / 关闭序 | `createTestServer` |

同一条业务规则只在一层断言：规则本身在单元层，装配层只证明「这条规则接上了」。

---

## 3. 实现要点

新增 `core/test-support/units.ts`：

1. `createTestStore`：读 `getModuleDefinition(unit)`，拼 `ctx = { log, env }`，`await create(ctx)`，
   再 `await init?.(value)`；handle 的 `clean` / `dispose` 直接调定义里的同名函数。
2. `createTestService`：读定义的 `uses`，按 `kind` 从 `deps` 取对应键，校验「不缺、不多」，
   拼 `ctx = { log, stores, configs, clients, services }`，其余同上。
3. 默认 logger：`{ debug() {}, info() {}, warn() {}, error() {} }`；`log` 可覆盖。
4. env 默认：`{ ...process.env }` 直接作为 `AppEnv<Env>`，**不调用** `prepareTestDatabase()`、
   `assertCleanableEnvironment()` 或任何派生逻辑。
5. 两个 helper 都从 `core/index.ts` 导出；`seed` 装载器仍不导出。

**明确不做**：

| 项 | 理由 |
|---|---|
| `createTestConfig` / `createTestClient` | config/client 通常就是普通对象，直接写字面量更短；需要真实工厂时走装配层 |
| 自动递归构造 `uses` 里的 service | 会变成第二个装配器，隐藏依赖顺序；依赖显式给值更清楚 |
| 在单元层跑 seeds / `readyTasks` | 属于装配期；单元层要状态就自己构造 |
| `vi.mock` / 模块级替换 | 绕开 `uses` 声明，测试测到的是另一套接线 |
| `as unknown as XxxContext` | helper 的作用就是让这句话不再出现 |

---

## 4. 验收

1. `createTestStore` 返回 `create` 的返回值，`init` 已调用；`clean()` / `dispose()` 调的是定义里那两个函数。
2. `createTestStore` 的 `env` 覆盖生效，未覆盖字段来自 `process.env` 快照。
3. `createTestService` 缺一个 `uses` 依赖 → 抛错并点名键；多给一个键 → 抛错。
4. `createTestService` 的 `ctx` 只含 `uses` 里的键（与装配器同一份视图规则）。
5. 两个 helper 都不触发 env / schema 闸门（不设置 `TEST_DATABASE_URL` 也能跑）。
6. 用 helper 写的 demo 测试能覆盖一个 store 和一个 service，且与同名的 `createTestServer` 测试结论一致。
7. 既有测试不改、全绿。

---

## 5. 落地顺序

| 步 | 内容 | 波及 |
|---|---|---|
| 1 | `core/test-support/units.ts` + 单测 | 新文件 |
| 2 | `core/index.ts` 导出 `createTestStore` / `createTestService` | 出口 |
| 3 | demo 增加一条 store 单测与一条 service 单测，作为用法样例 | `demo/` |
| 4 | `design.md` §7「测试支撑的出口」按本提案改写；删除 `createTestServiceContext` 的遗留说法 | 设计文档 |
