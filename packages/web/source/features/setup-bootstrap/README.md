# Setup Bootstrap

首次初始化的公共页面能力。和 `features/setup` 的业务静态配置表单不同，这里面向
「服务第一次启动时要创建什么」的自由组合场景。

## 边界：只处理最小可启动配置

setup 不是“首次把所有配置填完”的向导。只放没有它服务就无法启动或进入可操作状态的
最小配置，例如首个管理员账号、无法后置的必需地址或标识。非 account 服务连接账号服务的
地址与服务间凭据同样属于这里：没有它无法登录和鉴权，是进入系统的硬条件。SMTP、SMS、
对象存储、第三方 OAuth、LDAP、品牌、通知模板和高级策略都不属于这里。

可选能力默认关闭或留空；客户在管理端按需开启，开启时再校验该能力所需的配置。

## 分层

按中等粒度拆分，业务不需要直接拼 UI 原语，也不被整页字段锁死：

| 入口 | 职责 |
| --- | --- |
| `SetupBootstrapLayout` | 统一认证页壳：品牌位、标题说明、头部动作、桌面端说明侧栏 |
| `SetupBootstrapForm` | 通用初始化表单：值、字段错误、提交错误、提交态和提交按钮；字段通过 render prop 组装 |
| `SetupBootstrapTextField` / `SetupBootstrapPasswordField` | 统一风格的输入与密码字段，包含图标、错误位置和密码显隐 |
| `BootstrapSetupPage` | 标准管理员账号创建 preset：上述三层 + 用户名/密码/确认密码 |

需要只创建管理员时直接用 `BootstrapSetupPage`。业务还有启动必需项（例如必须事先确定的
公开地址或工作区标识）时，组合 `SetupBootstrapLayout` + `SetupBootstrapForm`，字段由业务
决定。确认密码这类只在页面内使用的字段不会进入提交载荷。

## 自定义初始化项

```tsx
import {
  SetupBootstrapForm,
  SetupBootstrapLayout,
  SetupBootstrapTextField,
} from '@taicode/common-web/features/setup-bootstrap'

<SetupBootstrapLayout title="初始化 Notice" description="首次运行，请填写基础配置">
  <SetupBootstrapForm
    initialValues={{ publicBaseUrl: '' }}
    validate={values => values.publicBaseUrl.trim() === '' ? { publicBaseUrl: '公开地址不能为空' } : {}}
    submit={values => setupService.submit(values)}
    submitLabel="完成初始化"
    onSuccess={() => navigate({ to: '/sign-in' })}
  >
    {({ values, errors, setValue, disabled }) => (
      <SetupBootstrapTextField
        id="public-base-url"
        label="服务公开地址"
        value={values.publicBaseUrl}
        error={errors.publicBaseUrl}
        disabled={disabled}
        onChange={value => setValue('publicBaseUrl', value)}
      />
    )}
  </SetupBootstrapForm>
</SetupBootstrapLayout>
```

## 标准管理员

```tsx
import { BootstrapSetupPage } from '@taicode/common-web/features/setup-bootstrap'

<BootstrapSetupPage
  submit={async values => {
    const success = await authService.submitSetup(values)
    if (!success) throw new Error(t('page.setup.error'))
  }}
  onSuccess={async () => {
    await services.bootstrap.ensureLoaded(true)
    navigate({ to: '/sign-in' })
  }}
  headerActions={<><LanguageSwitcher /><ThemeSwitcher /></>}
  brand={<><BrandMark /><span>Taicode Labs</span></>}
/>
```

提交失败时 `submit` 抛错；表单展示 `Error.message` 或 `submitErrorText`，并调用 `onError`。
返回 `false` 这类布尔结果由业务适配成异常。
