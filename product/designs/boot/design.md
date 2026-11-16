# base/boot：无 DI 的生命周期编排内核

> 状态：**M1–M3 已实现**（2026-11-16）。`createBoot` / `stage` / `beforeDispose` 已落地；
> server runtime 已迁移到 builder，公开 API 不变；旧 `BootScope` / token / `get` 已删除。
> web 侧**暂停**并回退到原 `ServiceRegistry`，恢复时按本文 §7 重做。
> 关联：`../create-server/proposals/N3-runtime-http-split.md`（server 分层）、
> `../create-server/proposals/N4-boot-shared-kernel.md`（跨端迁移与 web 历史）。

---

## 0. 决策摘要

1. **boot 是生命周期编排器，不是 DI 容器**：没有 token 注册表、没有 `get` / `override`、没有服务定位器。
2. **依赖显式传递**：service / module 的依赖在工厂闭包里直接构造，boot 不解析、不注入。
3. **stage 是显式顺序**：每个 stage 立即运行并返回 typed value；后续 stage 通过闭包引用前面的 value。
4. **server 的四个槽位是四个 stage**；web 的 MobX services 是 stage 产物（web 实现暂缓）。
5. **scope = 一个 Boot 实例**：SSR 每请求一个、HMR 换一个；没有父子容器。
6. **`clean` 只在需要测试复位的场景使用**（server）；web 忽略。

一句话：**boot 只负责「按顺序创建、初始化、复位、释放」，不负责「谁依赖谁」。**

---

## 1. 背景与本次收敛

- N3 把 server 拆成了 `runtime` / `api` 两层，`runtime` 已经不认识 Fastify。
- N4 尝试让 server 与 web 共用 `BootScope`；但 web 的「class + ServiceRegistry + `init(): boolean`」被判定为
  **旧模型**，最终决定：web 也走 boot，但 service 用 MobX 实现，**没有 DI**。
- 由此暴露出当前 `BootScope` 设计的根本问题：它同时承担了「生命周期」与「容器/查找」两件事，
  后者正是 DI 的雏形。本文把后者彻底删掉。

---

## 2. 目标与非目标

### 目标

- 跨环境（server / web / worker / CLI）复用同一套：
  - 有序创建；
  - `init` / `clean` / `dispose` 生命周期；
  - 失败回滚；
  - 作用域生命周期（SSR / HMR / 测试）。
- 与传输、框架、响应式库无关：不 import Fastify / React / MobX / Node API。
- 类型由值本身携带：`stage.value` 的类型就是工厂返回类型，不依赖 token 泛型。

### 非目标

- 不是 DI 容器：不做构造函数注入、token 解析、自动依赖排序。
- 不是服务注册表：不做「按类 / 按名字查找单例」。
- 不是插件系统：没有模块发现、目录扫描、生命周期相位表。
- 不提供全局单例：每个 Boot 实例就是一份独立世界。

---

## 3. 当前实现的审计

| 当前能力 | 判断 | 处理 |
|---|---|---|
| `BootStage` / 阶段顺序 / `init` / `clean` / `dispose` | 保留 | 成为核心 |
| 动态 stage（`modules: (ctx) => ...`） | 保留思想，但 API 改为 stage 工厂 | 无需 `ctx.get` |
| `BootModule.token` / `BootScope.get` / `has` | **删除** | 这是服务定位器 / DI |
| `override` | **删除** | 显式依赖不需要覆盖容器；测试直接构造替身 |
| `child(definition)` 父子作用域 | **删除** | scope = 独立 Boot 实例；局部实例用另一个 Boot 或直接构造 |
| `BootContext`（create 接收 get/has） | **删除** | 工厂只接收显式输入（env / log / 闭包） |
| `defineModule` / `defineStage` | 删除 | 由 `boot.stage(...)` 直接表达 |
| `clean` | 保留为可选生命周期 | 仅 server 测试复位使用；web 不实现 |
| init 失败逆序回滚 | 保留 | 由 Boot 统一处理 |
| dispose 单条失败只记日志 | 保留 | 关闭语义 |

---

## 4. 目标 API

```ts
// 只读输入：不是容器，不提供查找
interface BootOptions {
  readonly log?: BootLogger
  readonly service?: string
  readonly env?: unknown        // 由调用方持有并自行解释
}

interface StageLifecycle<Value> {
  init?(value: Value): void | Promise<void>
  clean?(value: Value): void | Promise<void>
  dispose?(value: Value): void | Promise<void>
}

interface BootStage<Value> {
  readonly name: string
  readonly value: Value
}

type BootState = 'idle' | 'running' | 'ready' | 'disposed'

interface Boot {
  readonly state: BootState

  /**
   * 立即执行一个 stage：
   * 1. 调 `run(options)` 得到 value；
   * 2. 调 `lifecycle.init()`；
   * 3. 记录 value / lifecycle，返回 typed handle。
   *
   * 失败：按已创建 stage 的逆序 `dispose()`，Boot 进入 disposed，原始错误冒泡。
   */
  stage<Value>(
    name: string,
    run: (options: BootOptions) => Value | Promise<Value>,
    lifecycle?: StageLifecycle<Value>,
  ): Promise<BootStage<Value>>

  /** 按 stage 顺序执行 `clean()`（server 测试复位） */
  clean(): Promise<void>

  /** 按 stage 逆序执行 `dispose()`；单条失败只记日志 */
  dispose(): Promise<void>

  /** 在逆序 dispose 之前执行（用于停掉配置刷新等后台资源） */
  beforeDispose(task: () => void | Promise<void>): void
}

function createBoot(options?: BootOptions): Boot
```

要点：

- **stage 是立即执行的**，不是先声明后运行。这样 `const stores = await boot.stage(...)`
  返回的 `stores.value` 类型精确，后续 stage 直接闭包引用。
- **没有 `get`**：`run` 拿到的 `options` 只有 log / service / env；依赖通过外层变量传入。
- **没有 token**：stage 的名字只用于日志 / 报错。
- **没有 override / child**：局部实例就是另一个 `createBoot()`；SSR / HMR 同理。
- `beforeDispose` 是关闭顺序的唯一例外：后台资源（配置刷新定时器）必须在业务 stage 逆序释放之前停掉。

---

## 5. 生命周期语义

```
创建：stage 按调用顺序
clean：stage 按调用顺序
关闭：beforeDispose（LIFO）→ stage 逆序 dispose
```

- `stage` 的 `run` 先于 `init`；`init` 失败视为该 stage 创建失败。
- 任一 stage 失败：已创建的 stage（含当前 stage 的 value）按逆序 `dispose`，然后拒绝。
- `clean` 失败**冒泡**；`dispose` 单条失败只 `log.error`，继续释放其余。
- `dispose()` 可重复调用（第二次是 no-op）；`clean()` 只在 `ready` 状态执行。
- `beforeDispose` 任务失败也只记日志，不阻断后续释放。

`state` 只用于诊断 / 测试：

```
idle → running → ready → disposed
              ↘ (失败) disposed
```

---

## 6. server adapter 映射

四个槽位是四个 stage，顺序与原设计一致：

```ts
const background = new Disposer({ log, label: 'background' })
const boot = createBoot({ log, service, env })
boot.beforeDispose(() => background.dispose())   // 先停配置刷新定时器

const stores = await boot.stage('stores', () => buildStores(ctx), {
  init: value => initUnits({ service, log, stage: 'stores', units: value.units }),
  clean: value => cleanUnits({ service, log, stage: 'stores', units: value.units }),
  dispose: value => disposeUnits({ service, log, stage: 'stores', units: value.units }),
})

const config = await boot.stage('config', () => loadConfig(stores.value))
const clients = await boot.stage('clients', () => buildClients(ctx, stores.value))
const services = await boot.stage('services', () => buildServices(ctx, stores.value, clients.value))
```

`lifecycle` 接收 stage 的 value（而不是闭包读 `stage.value`），因此不存在「初始化时赋值尚未完成」
的时序问题；后续 stage 通过闭包显式引用前面 stage 的 `value`，这就是全部依赖关系。

server 的 `RuntimeBootContext` 不再持有 `BootScope`；它持有 `Boot`，并通过返回的 stage handle
暴露 `stores / clients / services`。配置刷新、readyTasks、testdata 仍由 server 自己管理。

---

## 7. web 映射（暂缓实现）

- web 的 service 是 **MobX 对象**：`observable` / `computed` / `action` 由 service 自己使用。
- boot 只负责创建与生命周期；不订阅、不依赖 MobX。
- 依赖显式传递：

```ts
const boot = createBoot({ env })
const services = await boot.stage('services', () => {
  const api = createApiClient(env)
  const signin = new SigninService(api)     // 显式构造
  const access = new AccessControl(signin)
  return { signin, access }
}, {
  init: services => Promise.all([services.signin.init(), services.access.init()]),
  dispose: services => { services.signin.dispose(); services.access.dispose() },
})
```

- React 只做两件事：把 `services` 放进 context；组件用 `observer` 订阅 MobX。
- `useServices()` 是 typed 属性访问，不是 DI 容器。
- SSR：每请求 `createBoot()` + `dispose()`；HMR：旧 Boot `dispose()` 后重建。
- **不保留** `Service` 基类、`ServiceRegistry`、`fromClass`、`init(): boolean`。
- P6 已提交的 `web/services/boot` 是过渡原型，待本文实现的 Boot builder 落地后重写。

---

## 8. 迁移计划

| 阶段 | 动作 | 验收 |
|---|---|---|
| **M0** | 本文评审通过 | ✅ 设计定稿（2026-11-16） |
| **M1** | 实现 `createBoot` / `stage` / `beforeDispose`，补生命周期、回滚、重复 dispose 测试 | ✅ 已完成（2026-11-16）：`base/source/boot/builder.ts`，8 条测试；环境边界测试仍通过 |
| **M2** | server 从 `BootScope` / token 迁移到 Boot builder | ✅ 已完成（2026-11-16）：server 110 条测试全绿；公开 API 不变 |
| **M3** | 删除 `BootScope` / `BootContext` / `get` / `override` / token / `defineModule` / `defineStage` | ✅ 已完成（2026-11-16）：`scope.ts` 与旧类型删除；base/server/web 全量验证通过 |
| **M4** | 按 §7 重做 web（暂缓） | 另行设计 |

---

## 9. 待决问题

1. **`clean` 是否属于内核**：server 测试复位需要；web 不需要。建议保留为可选，内核不解释语义。
3. **`beforeDispose` 的顺序**：LIFO；是否需要独立阶段名用于日志？
4. **stage 是否允许返回 `undefined` / 多个值**：建议只返回一个 typed value；多值用对象。
5. **失败回滚是否也执行 `clean`**：建议只 `dispose`，`clean` 是测试语义。
6. **日志字段**：`{ service, stage, phase, error }`；是否保留 `unit` 字段由 adapter 自己补。
7. **SSR/HMR 的所有权**：由 web adapter 调用 `createBoot` / `dispose`；内核不感知 React。

---

## 9.1 实现状态（M1）

- `packages/base/source/boot/builder.ts`：`createBoot` / `stage` / `clean` / `dispose` / `beforeDispose`。
- 生命周期方法接收 stage value（`init(value)` / `clean(value)` / `dispose(value)`）。
- 失败回滚、beforeDispose LIFO、dispose 单条失败不阻断、并发 stage 拒绝。
- **M2 完成**：server `runtime/steps.ts` 不再有 token / `scope.get`；四个槽位改为 `ctx.boot.stage(...)`，`RuntimeBootContext.boot: Boot`，`buildShutdownFlow` 直接 `boot.dispose()`。
- **M3 完成**：删除 `scope.ts`、`BootScope` / `BootContext` / `BootModule` / `BootDefinition` / `defineModule` / `defineStage` 及对应测试；`base/boot` 只保留 builder + lifecycle + 公共类型。
- **web 暂停**：web 已回退到原 `ServiceRegistry`；恢复时按 §7 用 `createBoot` 重新实现，不再使用旧 API。

---

## 10. 与现有文档的关系

- **N3**：server 的 `runtime` / `api` 分层保持不变；只把 `RuntimeBootContext.scope: BootScope` 换成
  `boot: Boot`，四槽位映射方式不变。
- **N4**：web 迁移历史保留；其中 `BootScope` / token API 已被本文取代。
- 现有 `packages/base/source/boot` 作为过渡实现保留，M2/M3 完成后再删除冲突 API。
