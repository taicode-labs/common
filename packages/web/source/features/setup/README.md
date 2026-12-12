# Setup

跨服务统一的初始化 / 配置能力，分为三个层次：

| 入口 | 职责 |
| --- | --- |
| `SetupTemplate` | 页面结构：头部、左侧状态清单、表单分区、底部检查与提交区。字段和表单状态仍由业务页面持有 |
| `useSetupCheck` | 检查状态机：调用服务端检查接口、规范化值指纹、丢弃过期请求、维护提交闸门 |
| `SetupPage` | 由服务端返回的 `SetupManifest` 渲染完整页面：生成默认值、本地校验、合并本地与服务端 issue、检查后提交 |

需要特殊交互（例如对象存储探针）时直接组合 `SetupTemplate` 和 `useSetupCheck`；标准配置
页直接使用 `SetupPage`，不要在每个业务仓重复写字段渲染与检查逻辑。

## SetupPage

```tsx
import { SetupPage } from '@taicode/common-web/features/setup'

<SetupPage
  manifest={manifest}
  check={request => checkSetup({ body: request })}
  submit={values => saveSetup({ body: values })}
  onSuccess={() => {
    void navigate({ to: manifest.successRedirect ?? '/manage' })
  }}
/>
```

- `manifest` 由服务端 setup 接口返回，声明分区、字段、默认值、校验规则和翻译 key。
- `SetupPage` 用 `buildSetupDefaultValues` 生成初始值；`manifest.values` 提供整块默认值，
  字段级 `defaultValue` 优先。
- 检查前先运行 `validateSetupManifest`。本地 issue 存在时不会请求服务端，并会让上一次
  检查结论失效。
- 本地 issue 与服务端 issue 按 `path + code` 合并，服务端结果覆盖不了本地已经发现的
  同路径问题。
- 只有本地没有 issue、`useSetupCheck.canSubmit === true`，且检查后字段没有变化时才能提交；
  提交前还会再跑一次本地校验。

`SetupManifest` 刻意只支持少量字段类型（`text` / `url` / `password` / `number` /
`textarea` / `switch` / `select`）和基础规则，不包含表达式、条件显隐或远程联动。需要
这些能力时回到 `SetupTemplate` 手写业务页面。

## useSetupCheck

```tsx
const check = useSetupCheck({
  values: form.watch(),
  run: request => checkSetup({ body: request }),
})

<SetupTemplate
  title="初始化 Notice"
  sections={sections}
  status={check.status}
  issues={check.issues}
  canSubmit={check.canSubmit}
  onCheck={() => void check.check()}
  onSubmit={form.handleSubmit(submit)}
/>
```

状态机：

```text
idle ──检查──▶ checking ──▶ valid / invalid / failed
  ▲                              │
  └──────── 任一字段变更（stale）─┘
```

- `valid`：检查返回 `canSubmit`，且 issue 中没有 `severity === 'error'`。
- `invalid`：检查完成但存在阻断问题或服务端返回不可提交。
- `failed`：检查请求抛错；保留错误供页面展示。
- `stale`：检查通过后规范化指纹发生变化，提交按钮立即禁用，直到重新检查。
- 并发检查只认最后一次；旧请求晚返回时直接丢弃。
- `canSubmit` 是唯一提交闸门：状态为 `valid`、服务端 `canSubmit === true` 且当前不在检查中。
- `invalidate()` 用于切换编辑对象等场景，手动作废上一次结论。

`mode: 'update'` 时可传 `keys` 只检查配置键子集；密钥未改动时用
`useStoredSecrets: true` 让服务端读取库中旧值参与检查。

## 契约

请求 / 响应类型、manifest 与纯函数在 `@taicode/common-base` 的 `setup` 模块；zod schema
在 `@taicode/common-server/schema`：

```ts
import type {
  SetupCheckRequest,
  SetupCheckResult,
  SetupManifest,
  SetupIssue,
} from '@taicode/common-base'
import {
  setupCheckRequestSchema,
  setupCheckResultSchema,
  setupManifestSchema,
} from '@taicode/common-server/schema'
```

两边通过 `satisfies z.ZodType<...>` 绑定，改字段时编译期即可发现漂移。判定规则只有一条：
`issues` 中存在 `severity === 'error'` 时不能提交；服务端提交接口必须再跑同一套检查，
前端闸门只负责体验。
