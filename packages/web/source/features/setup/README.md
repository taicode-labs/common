# Setup Template

跨服务统一的初始化 / 配置页骨架。

## 设计边界

模板只负责页面结构：头部、左侧状态清单、表单分区、底部检查与提交区。
字段、表单状态和校验仍由业务页面持有——模板不接收字段定义，避免退化成表单引擎。

判定规则集中在一处：`issues` 中存在 `severity === 'error'` 时禁止提交。
前端禁用只是体验，服务端提交接口必须再跑同一套检查。

## 接入

```tsx
const check = useSetupCheck({
  values: form.watch(),
  run: request => checkSetup({ body: request }),
})

<SetupTemplate
  title="初始化 Notice"
  badge="首次部署"
  sections={sections}
  status={check.status}
  issues={check.issues}
  canSubmit={check.canSubmit}
  onCheck={() => void check.check()}
  onSubmit={form.handleSubmit(submit)}
  submitting={submitting}
/>
```

字段变更后 `useSetupCheck` 会依据规范化指纹自动回到 `stale`，
提交按钮随之禁用，直到重新检查通过。

## 契约

请求 / 响应类型在 `@taicode/common-base` 的 `setup` 模块，
zod schema 在 `@taicode/common-server` 的 `schema/setup`。
两边通过 `satisfies z.ZodType<...>` 绑定，改字段时编译期即可发现漂移。
