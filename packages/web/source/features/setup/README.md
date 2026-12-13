# Setup

跨服务统一的初始化页外观与检查状态机。common 只提供三个组合原语：

| 入口 | 职责 |
| --- | --- |
| `SetupTemplate` | 页面结构：头部、状态清单、表单分区、底部检查与提交区 |
| `SetupField` | 单个文本字段：标签、输入、说明与字段级问题；`path` 与服务端 issue 对齐 |
| `useSetupCheck` | 检查状态机：调用服务端检查接口、规范化值指纹、丢弃过期请求、维护提交闸门 |

## 字段由业务自己写

初始化表单不是服务端下发的 schema。字段、布局、条件显隐、默认值和提交载荷都由业务页面用
普通 JSX 持有：哪些字段出现、如何分组、何时启用，本来就是业务知识，交给静态代码表达最清楚。

```tsx
const [values, setValues] = useState({
  account: { serviceUrl: '', secretKey: '', secretValue: '' },
})

const check = useSetupCheck({
  values,
  run: request => checkSetup({ body: request }),
})

<SetupTemplate
  title="初始化 Notice"
  sections={[
    {
      key: 'account',
      title: '连接账号服务',
      children: (
        <YourField
          value={values.account.serviceUrl}
          onChange={next => setValues(previous => ({
            ...previous,
            account: { ...previous.account, serviceUrl: next },
          }))}
        />
      ),
    },
  ]}
  status={check.status}
  issues={check.issues}
  canSubmit={check.canSubmit}
  onCheck={() => void check.check()}
  onSubmit={() => submit(values)}
/>
```

服务端仍然负责权威校验：URL 格式、连通性、凭据有效性和跨字段规则都通过
`POST /system/setup/check` 返回字段级 issue。页面可以在提交前做最基础的即时校验，但不能把
它当成安全边界。

`SetupTemplate.sections[].key` 要与服务端 `SetupIssue.path[0]` 对齐，模板靠它把分区级状态
和错误放到正确位置。

## 初始化状态

是否已经初始化由各服务已有的公开系统信息接口提供（例如 `/system/config/public/get`、
`/system/info`），页面通过 `bootstrap` 读取。`/setup` 页面不需要、也不应该再拉一份专用
manifest 来获知初始化状态。

## 只收最小可启动配置

`/setup` 的判定标准只有一条：**没有它，服务无法启动或无法进入可操作状态**。数据库连接、
密钥、镜像参数这类部署环境配置继续留在 env / Helm，不进入页面。

可以出现在 setup：

- 首个管理员账号，或多服务场景下启用系统所必需的身份。
- 非 account 服务连接账号服务的地址与服务间凭据。这是登录与鉴权的硬前置，属于最小启动项。
- 服务启动后立即依赖、且没有合理默认值的公开地址或标识。

不应出现在 setup：

- SMTP、SMS、第三方 OAuth、LDAP、SSO 等可选集成。对象存储是发布类服务的例外：没有它
  无法发布制品，属于最小启动项。
- 品牌、通知模板、第三方回调、审计策略等运行期配置。
- 功能开关与高级策略。可选能力默认关闭或留空，客户在管理端按需开启。

可选依赖的默认值由服务端在写入时补齐，不需要客户端提交。例如 SMTP / SMS 故障转移参数应由
服务端使用内置默认配置，而不是出现在初始化表单里。

首次运行的「创建管理员账号」不是配置页，使用
`@taicode/common-web/features/setup-bootstrap` 的 `BootstrapSetupPage`。

## useSetupCheck

```tsx
const check = useSetupCheck({
  values,
  run: request => checkSetup({ body: request }),
})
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

`mode: 'update'` 时可传 `keys` 只检查配置键子集；密钥未改动时用
`useStoredSecrets: true` 让服务端读取库中旧值参与检查。这个模式用于管理端配置页复用检查
能力，不表示把完整配置重新塞回 `/setup`。

## 契约

请求 / 响应类型与纯函数在 `@taicode/common-base` 的 `setup` 模块；zod schema 在
`@taicode/common-server/schema`：

```ts
import type {
  SetupCheckRequest,
  SetupCheckResult,
  SetupIssue,
} from '@taicode/common-base'
import {
  setupCheckRequestSchema,
  setupCheckResultSchema,
} from '@taicode/common-server/schema'
```

两边通过 `satisfies z.ZodType<...>` 绑定，改字段时编译期即可发现漂移。判定规则只有一条：
`issues` 中存在 `severity === 'error'` 时不能提交；服务端提交接口必须再跑同一套检查，
前端闸门只负责体验。
