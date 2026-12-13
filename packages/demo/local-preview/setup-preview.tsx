import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CheckCircle2, XCircle } from 'lucide-react'

import {
  BootstrapSetupPage,
  SetupBootstrapForm,
  SetupBootstrapLayout,
  SetupBootstrapPasswordField,
  SetupBootstrapTextField,
} from '@taicode/common-web/features/setup-bootstrap'

import './preview.css'

type Status = 'idle' | 'success' | 'error'
type Mode = 'admin' | 'custom'

function Preview() {
  const [status, setStatus] = useState<Status>('idle')
  const [mode, setMode] = useState<Mode>(() => (
    new URLSearchParams(window.location.search).get('mode') === 'custom' ? 'custom' : 'admin'
  ))

  const run = async (field?: string) => {
    setStatus('idle')
    await new Promise(resolve => window.setTimeout(resolve, 700))
    if (field === 'error') throw new Error('演示失败：账号服务地址不能填 error')
  }

  return (
    <>
      <div className="fixed left-1/2 top-3 z-50 flex -translate-x-1/2 rounded-md border border-border bg-card p-1 shadow-md">
        {(['admin', 'custom'] as const).map(item => (
          <button
            key={item}
            type="button"
            className={
              mode === item
                ? 'rounded-sm bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground'
                : 'rounded-sm px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground'
            }
            onClick={() => {
              setMode(item)
              setStatus('idle')
            }}
          >
            {item === 'admin' ? '标准管理员' : '自定义初始化项'}
          </button>
        ))}
      </div>

      {mode === 'admin' ? (
        <BootstrapSetupPage
          headerActions={null}
          submit={async values => run(values.adminPassword)}
          onSuccess={() => setStatus('success')}
          onError={() => setStatus('error')}
        />
      ) : (
        <SetupBootstrapLayout
          headerActions={null}
          brand={<span className="text-sm font-medium text-foreground">Taicode Labs</span>}
          title="初始化 Notice"
          description="首次运行，请填写服务基础配置。"
          taglinePrimary="先完成最小配置"
          taglineSecondary="再进入控制台继续设置"
          asideDescription="这里用账号服务连接演示启动必需项：地址与服务间凭据是进入系统的硬条件，其他可选集成留到管理端再开。"
        >
          <SetupBootstrapForm
            initialValues={{ accountServiceUrl: '', accountSecretKey: '', accountSecretValue: '' }}
            validate={values => {
              const errors: Record<string, string> = {}
              if (values.accountServiceUrl.trim() === '') errors.accountServiceUrl = '账号服务地址不能为空'
              if (values.accountSecretKey.trim() === '') errors.accountSecretKey = '服务间鉴权 Key 不能为空'
              if (values.accountSecretValue.trim() === '') errors.accountSecretValue = '服务间鉴权 Secret 不能为空'
              return errors
            }}
            submit={async values => run(values.accountServiceUrl)}
            submitLabel="完成初始化"
            submittingLabel="初始化中…"
            submitErrorText="初始化失败，请重试"
            onSuccess={() => setStatus('success')}
            onError={() => setStatus('error')}
          >
            {({ values, errors, setValue, disabled }) => (
              <>
                <SetupBootstrapTextField
                  id="preview-account-service-url"
                  label="账号服务地址"
                  value={values.accountServiceUrl}
                  error={errors.accountServiceUrl}
                  disabled={disabled}
                  onChange={value => setValue('accountServiceUrl', value)}
                />
                <SetupBootstrapPasswordField
                  id="preview-account-secret-key"
                  label="服务间鉴权 Key"
                  value={values.accountSecretKey}
                  error={errors.accountSecretKey}
                  disabled={disabled}
                  onChange={value => setValue('accountSecretKey', value)}
                />
                <SetupBootstrapPasswordField
                  id="preview-account-secret-value"
                  label="服务间鉴权 Secret"
                  value={values.accountSecretValue}
                  error={errors.accountSecretValue}
                  disabled={disabled}
                  onChange={value => setValue('accountSecretValue', value)}
                />
              </>
            )}
          </SetupBootstrapForm>
        </SetupBootstrapLayout>
      )}

      {status === 'idle' ? null : (
        <div
          role="status"
          className={
            status === 'success'
              ? 'fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-sm text-white shadow-lg'
              : 'fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-md bg-red-600 px-4 py-2.5 text-sm text-white shadow-lg'
          }
        >
          {status === 'success'
            ? <CheckCircle2 className="size-4" aria-hidden="true" />
            : <XCircle className="size-4" aria-hidden="true" />}
          {status === 'success'
            ? '模拟提交成功'
            : '模拟提交失败：把账号服务地址改成 error 可再次触发'}
        </div>
      )}
    </>
  )
}

const container = document.getElementById('root')
if (container === null) throw new Error('missing #root')
createRoot(container).render(<Preview />)
