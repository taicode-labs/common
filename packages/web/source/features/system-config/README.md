# System Config

系统配置页的公共交互层。它统一「加载目录、卡片外观、编辑弹窗、草稿与保存状态」，
但不接管配置键、字段、默认值、校验规则和提交载荷。

## 边界

| 入口 | 职责 |
| --- | --- |
| `useSystemConfigCatalog` | 加载、刷新、错误态、按 key 索引；并发刷新只认最后一次 |
| `useConfigEditor` | 草稿克隆、路径读写、脏状态、结构化 / JSON 模式、校验、保存 |
| `SystemConfigContent` | 首载骨架、刷新失败、空目录、卡片网格 |
| `SystemConfigCard` | 配置项身份、启停状态、更新时间、编辑入口 |
| `SystemConfigEditorDialog` | 弹窗、模式切换、错误区、保存与取消 |
| `ConfigField` | 结构化表单的通用字段：文本、URL、密码、数字、多行列表、布尔 |

不做的事：

- 不从服务端读取 schema，也不根据 schema 动态生成字段。
- 不绑定 `react-hook-form` 或其他表单库。
- 不在 common 里写任何业务的配置键。
- 不接管业务页面的外层布局、版本信息或专属卡片。

## 基本用法

```tsx
import {
  SystemConfigCard,
  SystemConfigContent,
  SystemConfigEditorDialog,
  getConfigEnabled,
  useConfigEditor,
  useSystemConfigCatalog,
} from '@taicode/common-web/features/system-config'

const catalog = useSystemConfigCatalog({
  load: () => service.listConfigs(),
})

const config = catalog.byKey.get('account')
const editor = useConfigEditor({
  value: config?.value ?? {},
  validate: value => validateAccountConfig(value),
  submit: value => service.updateConfig('account', value, config?.description),
  onSuccess: () => toaster.success('已保存'),
})

<SystemConfigContent
  loading={catalog.loading}
  error={catalog.error}
  empty={catalog.configs.length === 0}
  onRefresh={() => void catalog.refresh()}
>
  <SystemConfigCard
    configKey="account"
    title="Account 服务"
    description="登录与鉴权的账号服务连接信息"
    icon={<ShieldCheck />}
    enabled={config === undefined ? null : getConfigEnabled(config.value)}
    updatedTime={config?.updatedTime}
    configured={config !== undefined}
    onEdit={() => setEditing(true)}
  />
</SystemConfigContent>

<SystemConfigEditorDialog
  open={editing}
  title="编辑 Account 服务"
  editor={editor}
  onClose={() => setEditing(false)}
>
  <AccountFields
    value={editor.draft}
    disabled={editor.saving}
    onChange={(path, value) => editor.setPath(path, value)}
  />
</SystemConfigEditorDialog>
```

## 配置值

`useConfigEditor` 默认提供结构化模式；传入 `children` 后 `SystemConfigEditorDialog`
会同时提供 JSON 模式。没有结构化字段时只显示 JSON。

值工具函数：

- `cloneConfigValue`：按 JSON 语义克隆配置值。
- `readConfigPath` / `writeConfigPath`：读写嵌套字段。
- `getConfigEnabled`：读取配置对象上的 `enabled`。
- `formatConfigValue` / `parseConfigValue`：JSON 文本与值互转。

## 启停

配置项是否可启停由业务决定。`SystemConfigCard` 只有在传入 `onToggle` 时才显示开关，
卡片内部维护 pending 态；请求失败通过 `onToggleError` 交给业务提示，避免每个页面
重复写一遍开关锁。
