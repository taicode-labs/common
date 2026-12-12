# 内核压力测试记录（demo 实验台）

用 demo 里的「内核实验台」把内核的边界情况跑了一遍，逐条对照设计文档。下面每一条都给出复现
方式、实际观测和代码位置；标「文档」的地方指 `module-kernel.md` 的对应小节。
本文只覆盖 demo 实验台上的实现偏差；notice 试点中暴露的契约缺口（真实业务里仍然要自己
补的能力）记录在 `notice-feedback.md`。

> **修复状态（2026-11-27）**：A1–A8 均已在 `feat/web-module-kernel` 上修复并补了测试
> （`core/standard-app.test.tsx`、`core/module.test.ts`、`core/guard.integration.test.tsx`、
> `core/route.test.ts`）。下文保留原始复现记录，修复后的行为以测试为准；同一轮还补齐了
> 标准应用能力（错误边界与内置 Suspense、`toaster`、主题、i18n，见 `module-kernel.md` 8.5）。
> A3 的调度已修复；`ready` 阶段随后补齐（首次提交后执行、失败进 `handle.readyErrors`），
> 见 `module-kernel.md` 6.3 / 8.3。

复现入口：`pnpm --filter @taicode/demo-web dev`，然后访问

| 场景 | 地址 | 关注点 |
| --- | --- | --- |
| 慢 init + loader | `#/lab/demo` | loader 执行时 service 是否已 init；无关模块何时 create |
| 祖先参数 | `#/lab/demo/leaf/1` | `props.params` 与 `router.match()` 是否含 `:scope` |
| 子节点 loader 失败 | `#/lab/demo/leaf/2?fail=true` | 父节点的 `error` 是否接管 |
| 非法 search | `#/lab/demo/leaf/1?fail=oops` | 解析失败落在哪个节点 |
| 函数式重定向 | `#/lab-go/demo` | 跳转目标、参数来源 |
| 派生 service | `#/lab/demo` 的「加一条任务」 | `follow` 是否实时同步 |
| head / meta | `#/lab/demo` 第四张卡片 | `document.title` 是否变化、meta 有没有消费者 |

实验台用到的模块：`packages/demo/source/pages/lab/*`、`lab-ready.service.ts`（init 等 800ms）、
`todos-stats.service.ts`（`follow(todos)` 的派生 service）。

## 结论总表

| # | 问题 | 严重度 | 与文档 | 状态 |
| --- | --- | --- | --- | --- |
| A1 | 错误边界不按「叶子 → 链上最近 → 应用」回退，父级 `error` 永远不生效 | 高 | 违反 5.3 / 5.9 / 9 | 已修复 |
| A2 | `router.match()` 丢掉祖先参数，且解析 search 会抛；`WebRouteMatchOf` 的类型与运行时不符 | 高 | 违反 5.13.6 / 1482 行 | 已修复 |
| A3 | 调度是「整批屏障」：慢 init 拖住无关模块的 create 与首屏；文档的 `ready` 阶段没有实现 | 中高 | 与 6.3 的措辞不符 | 已修复（按依赖逐个推进；`ready` 在首次提交后执行，失败进 `readyErrors`） |
| A4 | `head` 只有类型，没有任何运行时实现 | 中 | 违反 5.9 / 5.12 映射表 | 已修复 |
| A5 | `guard.ts` 与路由 `meta` 没接线：不导出、不执行 | 中 | 违反 5.4 | 已修复 |
| A6 | 初始匹配的 loader 失败被吞掉，宿主拿不到任何信号 | 低中 | 与 6.3 的失败语义不一致 | 已修复 |
| A7 | `StatefulService` 不会自动 `dispose`，`follow` 订阅在 HMR 下会挂到旧实例上 | 低 | 注释与实现不一致 | 已修复 |
| A8 | 节点级 `notFound` 基本不可达，「最深分组」语义未实现 | 低 | 违反 5.9 | 已修复 |

已确认按设计工作的部分挂在最后一节。

---

## A1 错误边界不回退

**现象**

`leaf/:id` 的 loader 抛错，页面上出现硬编码文案「页面渲染失败」；而它的父节点 `/lab/:scope`
明明声明了自定义 `error`（实验台里的「父级错误边界」卡片）。两条路径都复现：

- 硬加载 `#/lab/demo/leaf/2?fail=true` → 「页面渲染失败」；
- 客户端跳到带 `fail=true` 的叶子 → 同样。

**原因**

`router.tsx` 给**每一个**页面与分组节点都挂了 `errorComponent: RouteErrorView`：

- `packages/web/source/core/router.tsx:312`（page）、`:327`（group）

引擎的规则是「就近的 errorComponent 接管」，于是叶子节点自己的 `RouteErrorView` 一定先命中。
而 `RouteErrorView` 只读**本节点**的 `error`，没有再往上找：

- `packages/web/source/core/router.tsx:256-263`

结果就是：父级 `error` 只能接住「父级组件自己渲染抛的错」，接不到任何子节点的 loader / 渲染错误。
文档 5.3（错误表）和 5.9 写的是「叶子的 `error` ?? 链上最近的 `error` ?? 应用 `ui.error`」，
三档回退一档都没有。

**顺带的同类问题**

- 没有应用级 `ui.error` 槽位（`defineWeb` 只有 clients / services / routes / shell），
  文档 5.9 / 9 的 `ui` 配置整体不存在，最后那档只能落到硬编码文案；
- `notFound` 同理：`notFoundComponent` 也挂在每个节点上，而 TanStack 在**未匹配**时只交给根，
  节点级 `notFound`（含「最深已匹配分组」语义）实际不会命中。

**建议**

1. 编译期算出每个节点的「有效错误组件」＝本节点 `error` ?? 祖先最近的 `error`，没有就不挂
   `errorComponent`，让引擎按自己的规则上冒；`RouteErrorView` 改为读有效值。
2. 补 `ui` 槽位（`defineWeb` 的 `ui: { error, notFound, loading }`），作为最终兜底。
3. 补一组测试：叶子 loader 失败、叶子渲染失败、分组 loader 失败、未匹配路径各断言落点。

## A2 `router.match()` 的祖先参数与解析副作用

**现象**（`#/lab/demo/leaf/1`，URL 里 `scope=demo`）

- `props.params` = `{"id":"1"}`；
- `router.match()?.params` = `{"id":"1"}`；
- 想拿 `scope` 只能自己从 `match().path` 切字符串。

**原因**

`readMatch` 与 `RouteNodeView` 用同一套 `ownParamKeys` 过滤：

- `packages/web/source/core/router.tsx:422-425`（match）
- `packages/web/source/core/router.tsx:224`（props）

props 按「谁定义谁消费」过滤是对的；但 `match()` 是应用级视图，文档 5.13.6（1482 行）明确写
「`WebRouteMatchOf` 是应用级 match（shell / guard）：`params` 是完整 URL 参数」，而
`WebRouteMatchOf.params` 用的就是 `targetParams`（`route.ts:468-488`）。类型承诺的是完整参数，
运行时给的是过滤后的参数——类型与运行时相反。

**更麻烦的是它会抛**

`readMatch` 内部直接 `parseSearch`（`router.tsx:426`），解析失败就 throw。于是任何在渲染里
调用 `match()` 的组件，都会被**子路由 URL 的非法 search** 打挂：

- `#/lab/demo/leaf/1?fail=oops` → 整个实验台页面被父级错误边界替换，报
  `search 字段 "fail" 解析失败`。

一个只读的「当前匹配」查询接口不该让调用方承担抛错风险，尤其 shell 会每帧调用它。

**建议**

1. `match().params` 改成完整 URL 参数；节点自己的过滤只留在 props（或另给 `ownParams`）。
2. `readMatch` 不解析 search：返回原始 `searchStr` 和解析结果二选一，或返回
   `{ search, searchError }` 把失败交给调用方决定；`RouteNodeView` 也不该在每次渲染时重新
   `parseSearch`（现在每次渲染都新建对象，props.search 的引用不稳定）。
3. 祖先参数的正经通道：文档说「由父级组件通过 React Context 提供」，但内核没有给任何类型化的
   承载物。至少给一个 `useRouteParams()` / 节点级 Context，否则每个布局都要手写一段。

## A3 调度是整批屏障，慢 init 拖住无关模块与首屏

**实测**（实验台第一张卡片，硬加载 `#/lab/demo`）

```
labReady.init 开始于   21:28:09.190
labReady.init 完成于   21:28:09.995   （805ms）
todosStats 创建于      21:28:09.995   ← 与 labReady 毫无依赖关系
loader 执行于          21:28:10.008
外壳出现于              1100–1200ms
```

`todosStats` 只依赖 `todos`，却要等 `labReady` 的 init 跑完才被 create；每次硬加载首屏都固定
多等 800ms。

**原因**

调度主循环整批 `await`，而不是按节点推进：

- `packages/web/source/core/app.ts:518-540`：`await Promise.all([...createBatch, ...initBatch])`
  之后才进下一轮，所以「这一轮里最慢的 init」会把下一轮所有 create 一起拖住；
- `startWebApp` 在**全部** init 完成后才返回 handle（`app.ts:518`），挂载必然等最慢的 init。

代码注释与文档 6.3 的措辞是「create 只等依赖的 create，init 只等依赖的 init，互不依赖的模块并行」，
实际是「批内并行、批间同步」。文档 6.3 的 `ready` 阶段（首屏后执行、不阻塞渲染）在实现里完全
不存在：`define.ts` 没有 `ready` 字段，`WebAppHandle` 没有 `ready`。于是「init 必须快」这条
约束没有配套的逃生口，慢初始化只能阻塞首屏。

**建议**

- 短期：把 `withTimeout`/慢 init 的用法写进文档，并明确「init 会阻塞首屏」；
- 中期：调度改成每个节点在**自己的依赖就绪时**就启动下一阶段（promise 驱动，而不是批屏障）；
- 结构上：实现 `ready`（首屏提交后执行，不阻塞），让网络预热类初始化从 `init` 挪出去。

**修复情况**

- 已做：`app.ts` 的调度改成按依赖边逐节点推进，慢 `init` 不再拖住无关分支和首屏
  （`core/module.test.ts` 有对应用例）。
- 已做：`ready` 阶段已接入 `WebAppHandle.ready` / `readyErrors`，在首次提交后按依赖顺序
  执行且不阻塞首屏；网络预热仍可按场景放在 `ready`、页面 `loader` 或组件 effect 中。

## A4 `head` 只有类型

实验台节点声明了 `head: { title: '内核实验台', description: … }`，实测 `document.title` 一直是
`web 模块内核 demo`。全仓 `head` 只出现在类型声明里（`route.ts:58-67` 与各输入类型），没有任何
运行时消费者，也没有 `document.title` 写入。

文档 5.9（1162-1165 行）与 5.12 映射表都写了「客户端匹配变化时同步 title 与 meta」，测试计划
5.11 也列了 head 同步用例——实现缺失。

**建议**：要么按文档实现（root → leaf 合并、`data-route-head` 标记、清理旧标签），要么先把这个
字段从公开 API 里拿掉。声明了却不生效，比暂时没有更容易误导。

## A5 守卫与 `meta` 没接线

- `guard.ts` 定义了 `defineGuard` / `WebGuardContext` / `WebRequestContext`，有单测，
  但 `core/index.ts` 没有导出；
- `compileNode` 的 `beforeLoad` 只处理 `redirect`，从不执行守卫（`router.tsx:339-361`）；
- `meta` 会被合并并出现在 `router.match().meta` 里（实验台实测 `{"requiresAuth":true}`），
  但没有任何代码读取它。

结果：路由上写 `meta: { requiresAuth: true }` 只是装饰。文档 5.4 描述的是「`defineWeb` 注册一次，
每次导航按顺序执行，失败阻断导航」。

**建议**：本期要么把守卫接到 `beforeLoad`（注册表 + 失败 redirect/抛错），要么把 `guard.ts` 与
路由 `meta` 一起延后，不要留在公开面上形成「写了就生效」的错觉。

## A6 初始匹配的 loader 失败被吞

`createWebRouter` 的自加载：

- `packages/web/source/core/router.tsx:453`：`engine.load({ sync: true }).catch(() => {})`

初始路径的 loader 抛错时，错误被静默吞掉；应用照常挂载（渲染错误组件），但 `startWebApp`
无法知道首屏匹配失败，宿主也没有 `onError` / `readyErrors`（文档开放问题 8 提过）。

**建议**：把首次加载的失败收集到 handle（`readyErrors` 或 `onError` 选项），至少让宿主能上报。

## A7 `StatefulService` 不自动 dispose

`service-store.ts:101-106` 的注释写「模块图的 service 在 `defineService` 的 dispose 里调用」，
读者会以为这是自动的；实际 `defineService` 只透传用户显式写的 `dispose`
（`define.ts:162-169`）。派生 service 不写 `dispose` 时，`follow` 订阅会一直挂在来源上：

- HMR 只改派生 service 的文件时，来源 service 被沿用、派生实例重建，旧实例的 `follow`
  订阅还挂在沿用的来源上；
- 页面级 service 忘记在 effect 清理里 `dispose()` 时同理。

**建议**：`defineService` 对 `StatefulService` 实例自动串接 `dispose`（显式传入的优先），
或者把注释改成「必须显式写 `dispose: (service) => service.dispose()`」，并在 demo 里示范。

## A8 节点级 `notFound` 不可达

`RouteNotFoundView` 读本节点的 `notFound`（`router.tsx:266-272`），但未匹配路径由根路由接管，
深层节点拿不到渲染机会。文档 5.9 的「找已匹配到的最深分组」没有实现。

**建议**：与 A1 一起处理——在编译期按链回退，并在根上保留应用级兜底。

---

## 按设计正常工作的部分

- **派生 service**：`todosStats` 构造时 `follow(todos)`，点「加一条任务」后统计与列表同帧更新，
  页面只订阅派生 store 即可；`follow` 对同一来源只订阅一次、`dispose` 统一解绑（单测覆盖）。
- **loader 粒度**：客户端从 `leaf/1` 跳到 `leaf/3`，父节点 loader 不重跑（时间戳不变），叶子
  loader 重新执行；首屏 loader 在 service 全部 init 之后执行（虽然是靠 A3 的屏障换来的）。
- **函数式重定向**：`/lab-go/:scope` 在初始加载与客户端跳转都能落到 `/lab/demo/leaf/1`，
  `match.params` 只含重定向节点自己的参数（与文档一致）。
- **search**：默认值不写进 URL、未知键丢弃、非法值报错带字段名（A2 的问题是「谁来接这个错」，
  不是解析本身）。
- **嵌套渲染**：有 `children` 的页面节点保持挂载，切子路由只替换出口；分组节点只渲染 children。
- **补一条已知限制**：带 `component` 的节点不能有 index 子路由（文档 5.1 明说），所以
  「一个布局节点 + 它自己的首页」必须拆成「分组 + 相对路径页面」，实验台就是这么写的
  （`/lab` 分组 + `:scope` 页面）。能用，但多一层结构。
