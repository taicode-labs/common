# 埋点与遥测系统设计（草案）

> 状态：**草案，待评审**。本文只定义规范与边界，不含实现；实现落地后请同步补 `guide.md`（怎么接、怎么切后端、坑在哪）。
>
> 目标读者：准备接入埋点的 `@taicode/common` 使用方，以及后续维护 `telemetry` 能力的开发者。

---

## 1. 背景

`@taicode/common` 已经统一了服务端（`defineServer`）与前端（`defineWeb`）的装配方式。埋点目前处于各服务自建状态：

- 有些服务用日志代替事件，无法聚合、无法演化 schema；
- 一旦业务代码里 `import` 了某个厂商 SDK，后端就锁死了；
- 事件属性没有契约，同一个业务动作在不同服务里字段名不一致；
- 采集是同步的，网络抖动会拖慢业务接口。

本设计要解决的是**结构性**问题，不是「再加一个统计脚本」。

## 2. 目标

1. **无缝接入**：使用 common 的服务，接入埋点只需在 `defineServer` / `defineWeb` 里加一段声明，业务侧只调用 `track()`，不需要理解传输与后端。
2. **后端可切换**：从自建 collector 切到 ClickHouse、PostHog、OTLP，只改配置，**业务代码零改动**。
3. **不影响业务**：埋点异步、有界、可丢弃；任何传输失败不得影响请求结果或抛错。
4. **可治理**：事件有目录（注册制）、属性有契约（schema 校验）、敏感字段有白名单与脱敏、开关与采样可热切。

## 3. 非目标

- 不做产品分析看板（BI）；本设计只到「事件可靠落地 + 可查询」。
- 不做 A/B 实验框架、不做用户画像。
- 不替代日志与指标（log / metric / trace）；埋点是**业务事实**，与可观测性三件套并行存在，可互相引用 `traceId`，但不合并。

## 4. 关键决策

| 编号 | 决策 | 理由 |
|---|---|---|
| D1 | **业务只发领域事件，不认厂商** | 厂商名进入业务代码 = 后端再也换不掉 |
| D2 | **埋点是内核能力，不是业务依赖** | 与 auth / config 同级，才能做到「声明即接入」 |
| D3 | **Transport 是接口，配置决定实现** | 后端切换退化成一次配置变更 |
| D4 | **事件目录注册制** | 与权限目录（`registerOpenApi`）同一套治理哲学：未注册事件可被识别与告警 |
| D5 | **默认不采集 PII** | 合规成本远高于事后补救；采集范围必须显式声明 |

## 5. 分层

```
业务 handler / 页面
   │  ctx.telemetry.track(event, props)        app.track(event, props)
   ▼
@taicode/telemetry-core
   │  schema 校验 · PII 过滤 · 采样 · 有界队列 · 批量 · 重试 · 关闭时 flush
   ▼
Transport（可替换）
   ├─ ConsoleTransport   （开发：只打印）
   ├─ HttpTransport      （自建 collector /v1/events）
   ├─ OtlpTransport      （OTLP/HTTP）
   ├─ PostHogTransport   （第三方）
   └─ NoopTransport      （关闭）
```

规范要求：

- `telemetry-core` **不依赖** Fastify / React；只依赖 `base`。
- `common-server` / `common-web` 只做「采集与注入」，不做传输实现细节。
- 每个 Transport 都必须实现统一的批量语义（`send(events)`）。

## 6. 事件模型与契约

### 6.1 事件信封

| 字段 | 必填 | 说明 |
|---|---|---|
| `eventId` | ✅ | UUID v7，幂等去重键 |
| `event` | ✅ | 事件名，`服务.领域.动作`，如 `release.publish.create` |
| `eventVersion` | ✅ | 整数，契约演进用，只增不改语义 |
| `occurredAt` | ✅ | ISO8601，**业务发生时间**（非上报时间） |
| `service` | ✅ | 来源服务名（`defineServer.app.service`） |
| `source` | ✅ | `server` \| `web` |
| `actor` | ✅ | `{ type: 'user' \| 'organization' \| 'service' \| 'anonymous', id?: string }` |
| `sessionId` | ❌ | 前端会话；服务端可从 cookie/trace 关联 |
| `traceId` | ❌ | 与日志/链路打通 |
| `props` | ✅ | 业务属性，必须通过该事件 schema 校验 |
| `context` | ✅ | 自动采集的环境信息（见 6.3） |

### 6.2 命名与版本

- 事件名全小写、点分层级、最后一段是动作：`notice.message.send`、`release.archive.upload`。
- 禁止在事件名里带环境、版本、渠道（这些放 `context`）。
- 破坏性变更 → `eventVersion + 1`，新旧并行一段时间，看板按 `event + eventVersion` 聚合。

### 6.3 context（内核自动填充，业务不写）

`serverVersion`、`env`（development/production/test）、`route`、`operationId`、`httpStatus`、`durationMs`、`organizationId`、`requestId`、`clientIpHash`（哈希，不存原值）、`userAgentFamily`。

### 6.4 事件目录（注册制）

- 每个服务在 `defineServer({ telemetry: { events } })` 里声明自己会发的事件（名 + schema + 说明）。
- 服务启动时随操作目录一并上报到 collector 的**事件目录**（按 `service + event + version` 幂等 upsert）。
- collector 收到未注册事件：写入隔离桶 + 计数告警，不直接丢弃（避免上线期误杀），但看板默认不展示。

## 7. 服务端集成

### 7.1 声明

```ts
export const server = defineServer({
  app: { service: 'release', /* … */ },
  telemetry: {
    enabled: true,               // 也可由配置中心热切
    events: [PublishCreated, ArchiveUploaded],
    sampleRate: { default: 1, 'release.publish.track': 0.1 },
  },
  // …
})
```

### 7.2 自动事件

内核在 `onResponse` 阶段自动产生一条 `http.request` 事实事件（不是业务事件），字段来自 `context`。规则：

- 只对**业务路由**产生（框架内置路由如 `/health` 默认排除，可配置）；
- 采样独立于业务事件（默认 100% 或按 QPS 自适应）；
- 发送在响应之后异步进行，**绝不 await**。

### 7.3 业务事件

```ts
async handler(request, ctx) {
  const release = await ctx.services.release.create(/* … */)
  ctx.telemetry.track('release.publish.create', {
    productKey: release.productKey,
    version: release.version,
    archiveCount: release.archives.length,
  })
  return release
}
```

- `track` 是**同步返回 void**：入队即返回；队列满直接丢弃并 `dropped++`。
- 属性在入队前用事件 schema 校验；校验失败在生产环境**降级为计数 + 首条样本日志**，不抛错、不影响业务。

## 8. Web 集成

### 8.1 声明

```ts
export const app = defineWeb(browserPlatform, {
  telemetry: { enabled: true, endpoint: '/api/telemetry' },
  // …
})
```

### 8.2 自动事件

- `page.view`：路由变化（含首次），带 `route`、`referrer`、`durationMs`（离开上页时间）；
- `ui.click`：仅在元素带 `data-track="xxx"` 时采集，属性读 `data-track-props`（JSON，白名单校验）；
- 自动事件在前端批量（5s 或 20 条）发送，页面隐藏时 `sendBeacon` 兜底。

### 8.3 业务事件

`app.track('release.publish.create', props)` —— 与 server 同一套契约包，事件名可直接对齐。

## 9. 传输层与后端切换

### 9.1 接口

```ts
export interface TelemetryTransport {
  readonly name: string
  send(events: TelemetryEvent[]): Promise<void>   // 批量；抛错即视为失败，由 core 决定重试/丢弃
  shutdown?(): Promise<void>
}
```

### 9.2 配置（可热切）

```ts
export const telemetryConfig = defineConfig.from({
  name: 'telemetry',
  uses: [databaseStore],
  loader: systemConfigLoader('telemetry', TelemetryConfigSchema, DEFAULT_TELEMETRY_CONFIG),
})
// endpoint / transport / sampleRate / enabled 全在库里，改完下一次请求生效（沿用 configRefreshPlugin）
```

### 9.3 切换矩阵

| 场景 | transport | 说明 |
|---|---|---|
| 本地开发 | `console` | 只打印，不落库 |
| 默认生产 | `http` → 自建 collector | 起步方案 |
| 大数据量 | `http` → ClickHouse 写入端点 | collector 内部换存储，common 无感 |
| 第三方试用 | `posthog` | 验证「可切换」成立 |
| 紧急止血 | `noop` | 一行配置关闭全部埋点 |

## 10. 可靠性与成本

| 关注点 | 规范 |
|---|---|
| 队列 | 有界（默认 1000 条 / 进程），满则丢弃最旧并计数 |
| 批量 | 服务端 200 条或 1s；前端 20 条或 5s |
| 重试 | 最多 2 次，指数退避；仍失败则丢弃并计数（埋点不保证送达） |
| 关闭 | 进程退出前 `flush(timeout=2s)`，超时直接放弃 |
| 采样 | 按事件可配；采样决定在入队前，避免无效负载 |
| 观测 | core 暴露 `stats()`：`queued / sent / dropped / failed`，接入现有指标或 `/health` 扩展 |

**明确取舍**：埋点允许丢失，不允许影响业务。任何「为了不丢事件而阻塞请求」的实现都应被拒绝。

## 11. 数据落地（起步方案）

```sql
create table telemetry_event (
  event_id        uuid primary key,
  occurred_at     timestamptz not null,
  received_at     timestamptz not null default now(),
  service         text not null,
  event           text not null,
  event_version   int  not null,
  source          text not null,          -- server | web
  actor_type      text not null,
  actor_id        text,
  session_id      text,
  trace_id        text,
  props           jsonb not null default '{}',
  context         jsonb not null default '{}'
) partition by range (occurred_at);

create index on telemetry_event (service, event, occurred_at desc);
create index on telemetry_event (actor_type, actor_id, occurred_at desc);
create index on telemetry_event using gin (props jsonb_path_ops);
```

- 按月分区，保留期按事件类型配置（默认 90 天，聚合后删除明细）。
- 聚合表（`telemetry_daily`）由 collector 定时任务生成，看板只读聚合表。
- 事件量超过 ~1000 万/月再评估迁 ClickHouse；**迁移不影响 common 侧**。

## 12. 安全与合规

1. **白名单**：事件 schema 的属性是唯一允许上报的字段，未声明的属性被剥离。
2. **脱敏**：`email` / `phone` / `token` / `password` / `idCard` 等键名一律在 core 层剔除（即便 schema 里写了，也需显式 `pii: true` 才允许，且默认哈希）。
3. **IP**：只存哈希（每日盐），不存原值。
4. **保留期**：明细默认 90 天，可配置；删除接口按 `service + event` 维度支持合规删除。
5. **前端**：不在客户端内置第三方 key；第三方接入只发生在服务端 transport。

## 13. 里程碑

| 里程碑 | 内容 | 验收 |
|---|---|---|
| M1 | `telemetry-contract` + `telemetry-core`（Console/Http/Noop） | 单测覆盖采样/队列/丢弃/PII 剥离；本地打印事件 |
| M2 | `common-server` 内置 telemetry 插件 | release 接入后，`http.request` 与业务事件都能在 collector 查到 |
| M3 | `common-web` analytics 能力 | 页面/点击自动事件 + `app.track`，页面隐藏时能发出 |
| M4 | collector + 事件目录 + 日聚合 | 未注册事件进隔离桶并告警；切 PostHog 演练通过 |

## 14. 开放问题

1. 事件目录是否复用权限目录的上报通道（同一个 onReady、同一份 `registerOpenApi` 扩展），还是独立接口？
2. 服务端 `http.request` 事实事件是否默认开启？高 QPS 服务的成本与噪声如何权衡（建议默认开启 + 自适应采样）。
3. 前端 `ui.click` 的 `data-track-props` 是否需要 schema 才能上报，还是先宽松收集再收敛？
4. 多服务共享 `sessionId` 的打通方式（cookie 域策略 vs 显式透传）。
5. 事件 schema 放在各服务仓库（自治）还是集中在 `telemetry-contract`（统一）？倾向：**契约包提供基础类型与命名规范，具体事件由服务声明**。

## 附录 A：事件目录示例

```ts
export const PublishCreated = defineTelemetryEvent({
  event: 'release.publish.create',
  version: 1,
  description: '创建发布物',
  props: z.object({
    productKey: z.string(),
    version: z.string(),
    archiveCount: z.number().int().nonnegative(),
  }),
})
```

## 附录 B：与权限目录的关系

两者都是「服务把自身能力上报给中心，中心按 key 幂等 upsert」，但语义不同：

| | 权限目录 | 事件目录 |
|---|---|---|
| 上报内容 | operationId + roles | event + schema + version |
| 消费方 | account 权限中心 | collector |
| 目的 | 授权 | 治理与看板可用性 |

实现上可以共用启动期上报机制（`onReady`），但接口与数据模型独立，避免耦合。
