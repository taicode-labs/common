# 单 store / 单 service 测试（T5）

> 前置：`design.md` §7（测试支撑）、`T1-test-support-gaps.md`、`T4-store-seeds.md`。
> 状态：**提案**（helpers 尚未实现；`createTestServiceContext` 是旧架构的遗留名字，已不存在）。
> 结论：保留 `createTestServer` 作为**装配层**唯一入口；新增 `createTestStore` / `createTestService`
> 两个**单元层**入口——同一套 `create` / `init` 工厂、同一份 ctx 构造、同一份 env 结算，
> 不要求数据库、不发 HTTP，依赖由调用方显式给值。两者之间还有一层「真实装配但不发 HTTP」
> （`createTestServer` + `ts.services.x`），不在本提案的新增范围内，但要在文档里说清楚。

---

## 0. 问题

现在的测试能力只有 `createTestServer`：它证明的是「整份装配跑起来是对的」，适合路由、信封、
中间件、关闭序、seeds。但它不适合测**一个 store 的读写**或**一个 service 的业务分支**：

1. 每次都要过 `TEST_DATABASE_URL` / schema 闸门，哪怕被测单元根本不碰数据库；
2. 必须把无关的 config / client / service 一起装配；
3. 想替换一个依赖时，只能改组合，不能只给这一个依赖一个假值；
4. 业务分支（边界条件、错误路径）写在 API 测试里，失败时先怀疑路由/序列化，定位成本高。

结论：测试需要**分层**，而不是在一个入口上继续加参数。

| 层 | 入口 | 证明什么 | 代价 |
|---|---|---|---|
| 单元层 | `createTestStore` / `createTestService` | 这个单元的规则、状态变化、错误分支 | 毫秒级，不要求数据库、不发 HTTP；env 与装配层同一份结算 |
| 装配层 | `createTestServer` | 接线、路由、信封、中间件、seeds、关闭序 | 需要测试环境，慢一些 |

**两层用同一份 `create` / `init` / `dispose`**（store 另有 `clean`），单元层只是「替调用方把 ctx 拼出来」，
不是第二套构造逻辑。拼 ctx 也**不能**另写一份：`uses` 的键裁剪规则由装配器的
`createModuleContext` 提供，helper 与装配器调同一个函数（§3），否则两边会在「ctx 上有什么」
这件事上漂移。测试里能绿的，装配层不会因为换了入口而变红。

装配层其实已经能测单个 service：`ts.services.todo.add(...)` 不走 HTTP，拿到的是生产装配里的
那一份实例。它不适合的是「隔离依赖」——所有依赖都是真实的，想换一个假值只能改组合定义。
单元层补的正是这一点，不是替代品。

---

## 1. API

```ts
// core/test-support/units.ts

export interface TestUnit<Value> {
  readonly value: Value
  /** 调用单元自己的 `dispose(value)`；定义里没有就是 no-op */
  dispose(): Promise<void>
}

/** store 额外带 `clean()`：只有 store 声明它（`design.md` §4.1） */
export interface TestStoreUnit<Value> extends TestUnit<Value> {
  /** 调用 store 自己的 `clean(value)`；定义里没有就是 no-op */
  clean(): Promise<void>
}

export interface TestStoreOptions<Env = object> {
  /** 叠在测试 env 结算之上的代码覆盖（最高一层）；`ENV` 身份不在这里改 */
  env?: Partial<Omit<AppEnv<Env>, 'ENV'>>
  /** 默认是静默 logger；需要断言日志时传入 */
  log?: LoggerLike
}

/** 构造一个 store 实例（`create` + `init`） */
export function createTestStore<Name extends string, Value, Env = object>(
  unit: StoreUnit<Name, Value, Env>,
  options?: TestStoreOptions<Env>,
): Promise<TestStoreUnit<Value>>

/** 空视图 → 该层可以整个省略；非空 → 必须给全 */
type OptionalIfEmpty<Key extends PropertyKey, View> =
  Record<never, never> extends View ? { readonly [K in Key]?: View } : { readonly [K in Key]: View }

/** 依赖视图的键由单元的 `uses` 推出；同名单元按层分开，不会互相覆盖 */
export type TestServiceDeps<Uses extends readonly ModuleUnit[]> =
  OptionalIfEmpty<'stores', ViewOf<Uses, 'store'>> &
  OptionalIfEmpty<'configs', ViewOf<Uses, 'config'>> &
  OptionalIfEmpty<'clients', ViewOf<Uses, 'client'>> &
  OptionalIfEmpty<'services', ViewOf<Uses, 'service'>>

/** 所有依赖都可省时，参数本身可省 */
type ServiceDepsArg<Uses extends readonly ModuleUnit[]> =
  Record<never, never> extends TestServiceDeps<Uses> ? [deps?: TestServiceDeps<Uses>] : [deps: TestServiceDeps<Uses>]

/** 构造一个 service 实例（`create` + `init`）；依赖必须按 `uses` 给全 */
export function createTestService<Name extends string, Value, Uses extends readonly ModuleUnit[]>(
  unit: ServiceUnit<Name, Value>,
  ...args: ServiceDepsArg<Uses>
): Promise<TestUnit<Value>>
```

### 1.1 env 结算

`ctx.env` 与装配层同源：`createTestStore` 调 `prepareTestEnvironment()`（与 `createTestServer`
同一个函数，见 §5 第 0 步），再用 `resolveAppEnv` 展开扩展字段，最后合并 `options.env`。
优先级（低 → 高）：

```
框架默认 < 进程 / CI 注入 < .env.dev < .env < .env.local < .env.test < .env.test.local < options.env
```

- **`ENV` 是唯一例外**：始终以进程注入为准（没注入时才由文件决定，文件也没有就是 `test`）。
  否则 `.env.test` 里的 `ENV=test` 会遮住 CI 注入的 `ENV=production`，可清理环境闸门就看不到
  真实身份。`options.env` 的类型也把 `ENV` 排除在外。
- `mode: 'runtime'`（`startServer` / 工具进程）不变：进程注入仍高于任何文件。
- CI 想改测试目标：写 `.env.test.local`（机器级、gitignored）或给 `options.env`；两者同时写
  同一个键时 `options.env` 赢。

`uses` 以只读幻影字段留在 `ServiceUnit` 上（永不赋值，与 `value?` / `env?` 同一手法），
`defineService` 的返回值因此带着 `Uses` 元组。它加在**第 4 个泛型**上，`ModuleUnit` 本身不用动：

```ts
export type ServiceUnit<
  Name extends string = string,
  Value = unknown,
  Env = object,
  Uses extends readonly ModuleUnit[] = readonly ModuleUnit[],
> = ModuleUnit<'service', Name, Value, Env> & { readonly uses?: Uses }
```

前三段参数（含 `Env`）保持不变，既有写法全部可用。依赖视图在**编译期**就精确：

- 漏给某个 `uses` 里的单元 → 类型错误；
- 键名拼错（`memory` 写成 `memroy`）→ 类型错误；
- 在 `stores` 里塞一个 `uses` 之外的 store → 对象字面量的超额属性检查报错。

运行期仍按同一份 `uses` 复核「不缺、不多」，兜住「用变量展开」这类 TS 看不到的情况：

- 缺 → `[test-unit] service "todo" 缺少依赖 clients.profile（uses 里声明了）`；
- 多 → `[test-unit] service "todo" 多给了 stores.other：uses 里没有声明`。

值不做拷贝，原样传给 `ctx`（与装配器一致）。

---

## 2. 怎么用

### 2.1 单 store

```ts
import { createTestStore } from '@taicode/common-server'

import { memoryStore } from './units/memory-store.ts'

const { value, clean, dispose } = await createTestStore(memoryStore)

value.todos.set('t1', { … })
expect(value.todos.size).toBe(1)

await clean()            // 调 store 自己的 clean()
expect(value.todos.size).toBe(0)

await dispose()          // 调 store 自己的 dispose()
```

- **默认不装载 seeds**：seeds 属于装配期（`T4`），依赖 `deps` 拓扑与其它 store；单元测试直接
  构造自己需要的状态，比「跑一遍种子再断言」更小、更明确。
- 需要固定 env 时：`createTestStore(dbStore, { env: { DATABASE_URL: '…' } })`——代码覆盖是最高
  一层。默认按测试 env 结算（进程注入 + `.env*` 文件），没有连接串时 `DATABASE_URL` 就是 `''`，
  不需要伪造；有连接串时与装配层走同一条 `_test` 派生与 schema 闸门。真连库的 store 测试仍应
  优先走装配层。

### 2.2 单 service

```ts
const store = await createTestStore(memoryStore)

const { value: service } = await createTestService(todoService, {
  stores: { memory: store.value },
  configs: { settings: { greeting: '你好', pageSize: 2, profileServiceUrl: 'mem://', revision: 1 } },
  clients: { profile: { fetchProfile: async (name) => ({ name, level: name.length }) } },
})

// `add` 是同步方法：业务校验直接抛，不是 reject
expect(() => service.add('   ')).toThrow(UserError)
service.add('买牛奶')
expect(store.value.todos.size).toBe(1)
```

- **依赖的键名和类型都来自 `uses`**：`todoService` 声明了 `[memoryStore, settings, profileClient]`，
  所以 `stores.memory` / `configs.settings` / `clients.profile` 一个不能少、一个不能多。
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
| service 规则与真实 config / client / store 的配合 | `createTestServer` + `ts.services.x`（不经过 HTTP） |
| 路由 schema、鉴权、响应信封、错误码映射 | `createTestServer` + `app.inject` |
| 装配顺序、seeds、`reset()` / `reprovision()` | `createTestServer` |
| 中间件 / 插件 / 关闭序 | `createTestServer` |

中间那一层很便宜，常被忽略——它不需要新 API，只是**装配完直接读视图**：

```ts
const ts = await createTestServer(server)
ts.services.todo.add('买牛奶')
expect(ts.services.todo.list()).toHaveLength(3)
```

适合「规则本身没什么分支，但要确认真实 config / client 给的值是对的」；一旦需要替换依赖造
错误分支，就退到 `createTestService`。

同一条业务规则只在一层断言：规则本身在单元层，装配层只证明「这条规则接上了」。

---

## 3. 实现要点

新增 `core/test-support/units.ts`，并把装配器里拼 ctx 的那段抽出来共用：

1. `boot/modules.ts` 的 `createModuleContext` 入参从 `UnitRegistry` 放宽成结构性的
   `ModuleContextSource`（`env` / `log` / `stores` / `configs` / `clients` / `services`）。
   装配器传 registry（本来就满足），helper 传手写值——**键裁剪规则只有一份**。纯重构，
   输出不变，现有测试兜底。
2. `ServiceUnit` 增加第 4 个泛型 `Uses` 与只读幻影 `uses?: Uses`（`ModuleUnit` 不动），
   `defineService` 返回 `ServiceUnit<Name, Value, object, Uses>`。纯类型改动，既有两 / 三泛型的
   `ServiceUnit` 写法保持可用。
3. `createTestStore`：`getModuleDefinition(unit)` → `createModuleContext(source, unit)` →
   `await create(...)` → `await init?.(value)`；`clean` / `dispose` 直接调定义里的同名函数，
   未定义时 no-op。
4. `createTestService`：先按 `uses` 把 deps 校验成四份视图（不缺、不多，报错点名
   `clients.profile` 这样的完整键），再同上面一样构造。
5. 默认 logger：`{ debug() {}, info() {}, warn() {}, error() {} }`；`log` 可覆盖。
6. env 结算：调 `prepareTestEnvironment()`（T3 §3.2 第 1 步），再 `resolveAppEnv` 展开扩展字段，
   最后合并 `options.env`。为此 `mode: 'test'` 的 `loadLayers` 改成「进程 env 铺底 → 文件逐层
   覆盖」，`ENV` 仍从进程注入恢复；`mode: 'runtime'` 不变（§1.1）。
7. 两个 helper 与 `TestUnit` / `TestStoreOptions` / `TestServiceDeps` 从 `core/index.ts` 导出；
   `seed` 装载器仍不导出。

**明确不做**：

| 项 | 理由 |
|---|---|
| `createTestConfig` / `createTestClient` | config/client 通常就是普通对象，直接写字面量更短；需要真实工厂时走装配层 |
| 自动递归构造 `uses` 里的 service | 会变成第二个装配器，隐藏依赖顺序；依赖显式给值更清楚 |
| 在单元层跑 seeds / `readyTasks` | 属于装配期；单元层要状态就自己构造 |
| 直连数据库的 store 的单测 | 单元层不替它管理连接；需要真实连接的 store 用 `createTestServer` + `ts.stores.x` |
| `vi.mock` / 模块级替换 | 绕开 `uses` 声明，测试测到的是另一套接线 |
| `as unknown as XxxContext` | helper 的作用就是让这句话不再出现 |

---

## 4. 验收

**类型**

1. 漏给依赖、键名拼错、多给 `uses` 之外的键，都能用 `@ts-expect-error` 反证；所有依赖都可省时
   `deps` 参数本身可省。
2. `createTestStore` / `createTestService` 的 `value` 类型就是该单元 `create` 的返回类型。
3. 既有 `ServiceUnit<Name, Value>` 写法与 `ViewOf` 不受新增泛型影响。

**运行期**

4. `createTestStore` 返回 `create` 的返回值，`init` 已调用；`clean()` / `dispose()` 调的是定义里
   那两个函数，未定义时是 no-op。
5. `options.env` 覆盖生效；未覆盖字段按测试 env 阶梯结算（进程 env < 文件），没有 `.env` 文件时
   等于进程 env。
6. `createTestService` 缺一个 `uses` 依赖 → 抛错并点名完整键；多给一个键 → 抛错。
7. `createTestService` 的 `ctx` 只含 `uses` 里的键，且与装配器构造出的 `ctx` 逐键一致
   （两边调的是同一个 `createModuleContext`）。
8. 两个 helper 不要求 `TEST_DATABASE_URL`：没有连接串时 `DATABASE_URL === ''`；有连接串时
   `_test` 派生与 schema 闸门与装配层一致。
9. `mode: 'test'` 下文件覆盖进程注入，`ENV` 仍以进程注入为准；`mode: 'runtime'` 下进程注入
   覆盖文件（既有行为不变）。
10. 用 helper 写的 demo 测试能覆盖一个 store 和一个 service，且与同名的 `createTestServer`
    测试结论一致。
11. 既有测试不改、全绿。

---

## 5. 落地顺序

| 步 | 内容 | 波及 |
|---|---|---|
| 0 | `mode: 'test'` 的 env 阶梯（进程 env 铺底、文件逐层覆盖、`ENV` 例外）；`prepareTestDatabase` → `prepareTestEnvironment`（无 URL 不拒绝，T3 §3.2） | `modules/env`、`test-support/environment.ts`、`demo/vitest.config.ts` |
| 1 | `createModuleContext` 入参放宽为 `ModuleContextSource` | `core/boot/modules.ts`（无行为变化） |
| 2 | `ServiceUnit` 幻影 `Uses` + `defineService` 返回类型 | `core/units.ts`（纯类型） |
| 3 | `core/test-support/units.ts` + 单测 | 新文件 |
| 4 | `core/index.ts` 导出 helper 与 `TestUnit` / `TestStoreOptions` / `TestServiceDeps` | 出口 |
| 5 | demo 增加一条 store 单测与一条 service 单测，作为用法样例 | `demo/` |
| 6 | `design.md` §7.4（env 优先级按第 0 步改写）、§7「测试支撑的出口」与 T1 入口表按本提案改写；删除 `createTestServiceContext` 的遗留说法 | 设计文档 |

第 0 步是唯一改变既有入口行为的一步：`createTestServer` 在 `mode: 'test'` 下的 env 优先级随之
变化（本仓没有 `.env*` 文件，现有测试不受影响）。第 1、2 步各自都是纯重构 / 纯类型，可单独提交
且不改变行为；第 3 步依赖它们；第 5 步只加示例。
