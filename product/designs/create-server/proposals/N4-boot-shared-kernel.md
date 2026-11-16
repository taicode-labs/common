# `boot` 共享内核：统一 server 运行时与 web ServiceRegistry

> 状态：**方向已定，web 实现暂缓**（2026-11-16）。
> 关联：`N3-runtime-http-split.md`（server 的运行时 / API 分层）、`../../boot/design.md`（内核目标设计）。
>
> ⚠️ **设计更新（2026-11-16）**：`boot` 内核的目标设计已收敛到 `product/designs/boot/design.md`——
> **无 DI、无 token/get/override**，stage 立即执行并返回 typed value。M1（builder）与 M2（server 迁移）
> 已实现；server 已不再使用 `BootScope` / token。本文中的旧 API 仍保留给 web 原型（M3 删除）；
> web 的 P6 原型（`BootProvider` + `fromClass`）待按新设计重做。
>
> 决策：把服务运行时的**同构内核**放进 `@taicode/common-base/boot`，由它**替换 web 现有的 `ServiceRegistry` + `Service` 机制**；server 的公开 API（`defineServer` / `startServer` / `createTestServer` / `generateOpenApi`）保持不变，只在内部改用同一内核。

---

## 0. 结论先行

1. **共享的是内核，不是整个 core**：模块定义、作用域、生命周期、阶段顺序、上下文视图进 `base/boot`；env 加载、测试库闸门、testdata、进程信号、HTTP/Fastify 留在 server。
2. **web 的 `ServiceRegistry` 被替换，而不是并存**：`ServiceProvider` / `useService` / `useLocalService` 的语义在新内核上重建，旧机制在迁移完成后删除。
3. **内核零环境依赖**：不得 import `node:*`、`process`、`dotenv`、`react`、`mobx`、`fastify`。环境差异由 adapter 提供（server：env/DB/HTTP；web：构建期 env/React/MobX）。
4. **命名避开 `stores`**：web 的 store 是状态容器，server 的 `stores` 是基础设施。共享 API 用 `module` / `service`；server 侧保留槽位名作为别名，不影响业务。

---

## 1. 现状对照

### 1.1 server（`@taicode/common-server`）

```
env → stores → config → clients → services → API 装配
生命周期：init（声明序） / clean（测试复位） / dispose（倒序）
```

- 定义是 `RuntimeDefinition`（`app` / `roles` / `stores` / `config` / `clients` / `services`）；
- 单元可包裸对象（`defineStore` / `defineClient` / `defineService`）；
- 复位与关闭有严格阶段顺序（`stores → clients → services`，关闭逆序）；
- 配置按节拍自动重跑，`ctx.config` 是稳定 Proxy；
- 测试入口 `createTestServer` 依赖 `clean()` 回到基线。

### 1.2 web（`@taicode/common-web`）

- `Service` 抽象类：`inited: boolean` + `init(): Promise<boolean>`。
- `ServiceRegistry`（`services/service/service.ts`）：
  - **类为键**，惰性 `new ServiceClass()` 并缓存单例；
  - 支持父子 registry（子树覆盖父级）；
  - `setValue(provide, value)` 直接注入实例；
  - `createLocal()` 创建局部实例（`useLocalService`）。
- `ServiceProvider` 在 React 树里创建 registry，`InitService` 在挂载时初始化；
- `useService` / `useLocalService` 用 MobX `reaction` 订阅选择器；
- `init()` 返回非 boolean 会抛错；**其它 init 错误被吞掉**（只把 `inited` 设为 false）；
- 初始化用 `Promise.all`，**没有顺序、没有依赖注入、没有 dispose**；
- 服务类构造函数无参数（`new ServiceClass()`）。

**存量盘点（2026-11-16）**：生产代码只有两个 `Service` 子类（`SigninService`、`CachedFetchService`），`ServiceProvider` 只在 signin feature 使用一次，`useService` / `useLocalService` 只出现在 `service.test.tsx`。迁移面比预想小，适合先在一个 feature 上验证内核，再删旧机制。

### 1.3 重叠与差异

| 能力 | server | web | 统一后的归属 |
|---|---|---|---|
| 模块/服务定义 | 槽位工厂 + 单元 | 类 + `init` | 内核：`defineModule` / 单元壳 |
| 实例缓存 | 每 app 一份 | registry 单例 / local | 内核：`BootScope` |
| 作用域 | 每 app + 测试复位 | 父子 registry / 局部实例 | 内核：root scope + child scope |
| 生命周期 | init / clean / dispose | init | 内核：init / clean / dispose（clean 可选） |
| 顺序 | 阶段 + 声明序 | 无 | 内核：阶段 + 声明序，dispose 逆序 |
| 依赖声明 | creator 显式传入 | 无（无参构造） | 内核：creator 接收 scope/context；不引入 dependsOn |
| 错误语义 | 启动失败冒泡 | init 错误被吞 | 内核：默认冒泡；adapter 决定呈现方式 |
| 配置刷新 | 有 | 无 | server adapter |
| env | dotenv + process | 构建期 env | 各 adapter |
| 订阅/响应式 | 无 | MobX reaction | web adapter |
| HTTP/Fastify | 有 | 无 | server adapter |

---

## 2. 内核设计（`@taicode/common-base/boot`）

### 2.1 概念

- **Module**：一个有名字的值 + 可选生命周期。server 的 store/client/service、web 的 service 都是 module。
- **BootScope**：一次装配的实例容器，负责创建、缓存、初始化、清理、释放 module。
- **ModuleContext**：factory 可见的只读视图（已完成阶段 + 当前 scope），按阶段收窄。名字避开 server 的 `RuntimeBootContext` / `ApiBootContext`。
- **Definition**：有序的 module 阶段声明；server 用四个槽位，web 用 `config` / `services`。

### 2.2 API（已实现）

```ts
// 单元与生命周期复用 server 现有形状
interface ModuleLifecycle {
  init?(): void | Promise<void>
  clean?(): void | Promise<void>   // 仅测试复位使用；web 忽略
  dispose?(): void | Promise<void>
}

interface LifecycleEntry extends ModuleLifecycle {
  readonly name: string
}

// 定义：阶段名 + 模块；模块的 token 可以是字符串 / symbol / 类
interface BootModule<Value = unknown> {
  readonly token: unknown
  readonly create: (ctx: BootContext) => Value | Promise<Value>
  readonly lifecycle?: ModuleLifecycle
}

type BootStageModules =
  | readonly BootModule[]
  | ((ctx: BootContext) => readonly BootModule[] | Promise<readonly BootModule[]>)

interface BootStage {
  readonly name: string
  readonly modules: BootStageModules   // 动态形式：前序阶段完成后产出本阶段模块
}

interface BootDefinition {
  readonly stages: readonly BootStage[]
}

// 作用域：root + child（web 子树 / SSR 请求 / 局部服务）
interface BootScope extends BootContext {
  readonly state: 'idle' | 'initializing' | 'initialized' | 'disposed'
  get<T>(token: unknown): T
  override<T>(token: unknown, value: T): void
  child(definition: BootDefinition, options?: BootOptions): BootScope
  init(): Promise<void>
  clean(): Promise<void>
  dispose(): Promise<void>
}

function defineModule<Value>(token: unknown, create: (ctx: BootContext) => Value | Promise<Value>, lifecycle?: ModuleLifecycle): BootModule<Value>
function defineStage(name: string, modules: readonly BootModule[]): BootStage

async function boot(definition: BootDefinition, options?: {
  log?: BootLogger
  service?: string
  parent?: BootScope
}): Promise<BootScope>
```

`env` 不在内核 options 里：adapter 在自己的闭包里持有它（server 用 dotenv / `process.env`，web 用构建期 env），
内核只负责「按阶段创建 + 生命周期 + 作用域」。

约束：

- **语言层面零环境依赖**：不 import `node:*` / `process` / `react` / `mobx` / `fastify` / `dotenv`。
- **阶段串行**：阶段按声明序，阶段内 module 按声明序 `init`；`dispose` 在阶段内逆序、阶段间逆序。
- **child scope**：先初始化父级，再初始化子级；子级可覆盖同名 module；销毁顺序相反。
- **错误**：`init`/`clean` 失败默认冒泡；`dispose` 逐步聚合（与 server 现有语义一致）。
- **不引入 `dependsOn`**：module 之间的引用在 creator 内显式传入，顺序由阶段与声明序表达（沿用设计 D8）。

### 2.5 实现状态（2026-11-16）

- **已实现 B1**：`packages/base/source/boot/`（`types.ts` / `lifecycle.ts` / `scope.ts` / `index.ts`），10 条测试覆盖阶段顺序、动态阶段、逆序 dispose、init 失败回滚、子作用域 / override、错误语义。
- **已接入 server（P5a + P5b）**：`core/runtime/lifecycle.ts` 委托内核生命周期；`runtime/steps.ts` 将 `stores / config / clients / services` 映射为四个 stage，`RuntimeBootContext` 持有 `BootScope`。`ShutdownUnits` 与 `runtime/shutdown.ts` 已删除，关闭 / 复位统一走 `scope.dispose()` / `scope.clean()`。
- **web 原型（B3–B5）**：曾提交 `@taicode/common-web/services/boot`（`BootProvider` / `useModule` / `useScopedModule` / `fromClass`）并删除旧 `ServiceRegistry`。
  但方向已改为「web service 用 MobX 实现、**没有 DI**」，该原型待按 `../../boot/design.md` 重做。
- **当前语义**：`BootProvider` 在全部模块初始化完成前渲染 `fallback`；init 失败会抛出（交给 error boundary）。`useScopedModule` 初始化完成前返回 `undefined`。这些语义会在新设计中重新评估。

### 2.3 与 server 的映射

| server 概念 | boot 内核 |
|---|---|
| `env` | `boot({ env })` 的输入，内核不解析 |
| `stores` / `clients` / `services` | 三个 stage，stage 内键即 module 名 |
| `config` | stage；刷新由 server adapter 持有定时器并原子替换上下文视图 |
| `defineStore` / `defineClient` / `defineService` | `defineModule` 的槽位别名（保留现有导出） |
| `RuntimeBootContext` | `BootContext` + server 专属字段（env/configAccess/...） |
| `cleanServerUnits` / `disposeUnits` | `BootScope.clean()` / `.dispose()` |
| 测试复位 | `scope.clean()` + 基线重放 + testdata（server adapter） |

**公开 API 不变**：`defineServer` / `startServer` / `createTestServer` / `generateOpenApi` 的签名与行为保持；内核是内部实现。

### 2.4 与 web 的映射

| web 概念 | boot 内核 |
|---|---|
| `Service` 类 | `defineModule(instance)` 或 `fromClass(ServiceClass)` creator |
| `ServiceRegistry.get` | `scope.get` |
| 父子 registry | `scope.child()` |
| `setValue(provide, value)` | `scope.override(provide, value)` |
| `createLocal` | 独立 child scope（不写回父级） |
| `ServiceProvider` | React adapter 创建/持有 root scope |
| `useService(Class, selector)` | `useModule(token, selector)`，保持 MobX reaction |
| `useLocalService` | `useScopedModule(token)`，scope 随组件生命周期 |
| `inited` / `init(): boolean` | `ModuleLifecycle.init()` + adapter 暴露状态；**旧返回 boolean 的契约废弃** |
| `Promise.all` 无顺序初始化 | 按声明序初始化；错误不再被吞 |

---

## 3. web adapter（`@taicode/common-web`）

### 3.1 组件与 Hook

```tsx
// 根：创建一次 root scope，挂载时 init，卸载/HMR 时 dispose
<BootProvider definition={appDefinition} fallback={...}>
  <App />
</BootProvider>

// 使用：按 token 取 module；selector 仍走 MobX reaction
const user = useModule(UserService, s => s.current)
const local = useScopedModule(EditorService)
```

- `BootProvider` 只做 **scope 生命周期 + React context**；不实现业务。
- `useModule` 订阅语义保持现状：无 selector 时监听整个 module，有 selector 时只在该结果变化时刷新。
- `useScopedModule` 用 `useState` 懒创建 child scope，卸载时 `dispose()`，保证局部实例引用稳定。
- HMR：adapter 在模块热替换时 `dispose` 旧 scope 并重建；业务 module 的 `dispose` 要可重复调用（幂等）。
- SSR：每个请求创建独立 scope，渲染结束后 `dispose`；禁止模块持有请求外状态。

### 3.2 类兼容层

现有服务是类，且构造函数无参数。迁移期提供：

```ts
function fromClass<T>(ServiceClass: new () => T, lifecycle?: ModuleLifecycle): Module<T>
```

- 先 `new ServiceClass()`，再按 `ModuleLifecycle` 接 `init` / `dispose`；
- 需要依赖的类改为 creator：`(ctx) => new UserService(ctx.get(ApiClient))`；
- `init(): boolean` 的旧契约不再支持：返回值不是 void/undefined 时**启动失败**，迁移时逐个改。

### 3.3 错误语义的变更（需要确认）

现状：`init()` 抛错被吞掉，只把 `inited` 设为 false，组件继续渲染。
统一后：**init 失败 = boot 失败**，由 React error boundary / `BootProvider` 的 fallback 呈现。

这是有意的行为变更：吞掉初始化失败会让页面在没有数据依赖的情况下继续运行，问题被推迟到某个 handler。迁移时需要在 web 侧确认 error boundary 的位置。

---

## 4. 迁移计划

| 阶段 | 动作 | 验收 |
|---|---|---|
| **B0** | 盘点 web 的 `Service` 子类、`useService` / `useLocalService` / `ServiceProvider` 调用点；确认 init 错误语义 | ✅ 已完成（2026-11-16）：2 个 `Service` 子类、1 处 `ServiceProvider` |
| **B1** | 在 `base/boot` 实现内核（无 Node/React/MobX 依赖），补生命周期 / scope / 错误测试 | ✅ 已完成（2026-11-16）：7 条测试；`base` 无新增依赖 |
| **B2** | server adapter 改用内核，公开 API 不变 | ✅ 已完成（2026-11-16）：四个槽位映射为 stages，`RuntimeBootContext` 持有 `BootScope`；server 110 条测试全绿 |
| **B3** | web adapter：`BootProvider` / `useModule` / `useScopedModule` | 🔁 原型已提交；按 no-DI 设计重做 |
| **B4** | 迁移 web 服务（MobX service，无 DI） | 🔁 原型迁移了 signin；待按新设计重写 |
| **B5** | 删除 `ServiceRegistry`、旧 hooks | ✅ 已删除（原型阶段），后续不再恢复 |

**最低验收线**：同一个 `boot` 内核同时驱动 server 的四个槽位与 web 的 `BootProvider`；base/boot 的 import 图中没有任何环境依赖。

---

## 5. 风险与待决问题

1. **行为变更**：web 的 init 错误从「吞掉」改为「启动失败」，需要确认 error boundary 与降级策略。
2. **类 vs creator**：现有类无参构造；哪些服务需要注入依赖、哪些保持 `fromClass`，需要逐个盘点。
3. **懒加载语义**：现有 registry 是「首次 `get` 时创建」；内核若在 `boot()` 时全部创建，会改变时序与副作用。需要决定是否保留惰性 module（lazy stage）。
4. **父子 scope 的覆盖规则**：同名覆盖、局部实例是否可见父级、销毁顺序，需要写死并测试。
5. **MobX 耦合**：内核不能依赖 MobX；`inited` / `loading` 等可观察状态由 web adapter 维护。
6. **server `clean` 的跨端语义**：web 没有测试复位；内核把 `clean` 定义为可选，server adapter 保留严格语义。
7. **命名**：shared API 用 `module` / `service`；server 的 `stores` 只作为槽位别名保留，避免与 web 状态库冲突。
8. **包边界**：`base/boot` 子路径 vs 独立包。建议先用子路径（`exports` 已支持 `./*`），等内核 API 稳定后再评估独立包。

---

## 附：相关文件

- server 运行时类型：`packages/server/source/core/runtime/types.ts`
- server 装配步骤：`packages/server/source/core/boot/steps.ts`
- web 现有实现：`packages/web/source/services/service/service.ts`
- base 现有基础：`packages/base/source/service/service.ts`、`packages/base/source/disposer/index.ts`
- 分层提案：`N3-runtime-http-split.md`
