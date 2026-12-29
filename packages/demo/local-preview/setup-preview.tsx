import { useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { CheckCircle2, XCircle } from 'lucide-react'

import { CardStack } from '@taicode/common-web/components/card-stack'
import { Button, Field, Input } from '@taicode/common-web/ui'

import './preview.css'

type Status = 'idle' | 'success' | 'error'
type Mode = 'admin' | 'custom'

interface PageShellProps {
  readonly title: string
  readonly description: string
  readonly children: ReactNode
}

function PageShell({ title, description, children }: PageShellProps) {
  return (
    <section className="min-h-dvh bg-background">
      <header className="flex items-center justify-between px-4 py-4 sm:px-6">
        <span className="text-ui-sm font-medium text-foreground">Taicode Labs</span>
        <span className="text-ui-xs text-muted-foreground">CardStack preview</span>
      </header>
      <main className="mx-auto w-full max-w-[44rem] px-4 pb-16 pt-10 sm:px-6">
        <header className="mb-6 text-center">
          <h1 className="text-ui-xl font-semibold text-foreground">{title}</h1>
          <p className="mt-2 text-ui-md text-muted-foreground">{description}</p>
        </header>
        {children}
      </main>
    </section>
  )
}

interface TextFieldProps {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly type?: 'text' | 'url' | 'password'
  readonly error?: string
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly onChange: (value: string) => void
}

function TextField(props: TextFieldProps) {
  const { id, label, value, type = 'text', error, disabled, placeholder, onChange } = props
  return (
    <Field data-invalid={error === undefined ? undefined : true}>
      <Field.Label htmlFor={id} className="text-ui-sm">{label}</Field.Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={event => onChange(event.target.value)}
      />
      <Field.Error id={`${id}-error`} errors={error === undefined ? [] : [{ message: error }]} />
    </Field>
  )
}

interface PreviewProps {
  readonly onStatus: (status: Status) => void
  readonly mode: Mode
}

function AdminPreview({ onStatus, mode }: PreviewProps) {
  const [values, setValues] = useState({ username: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const nextErrors: Record<string, string> = {}
    if (values.username.trim() === '') nextErrors.username = '管理员用户名不能为空'
    if (values.password.length < 6) nextErrors.password = '密码至少 6 位'
    if (values.confirm !== values.password) nextErrors.confirm = '两次输入的密码不一致'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    onStatus('idle')
    await new Promise(resolve => window.setTimeout(resolve, 600))
    setSubmitting(false)
    onStatus('success')
  }

  return (
    <PageShell title="系统初始化" description="首次运行，请创建初始管理员账号。">
      <CardStack data-motion="none">
        <CardStack.Current>
          <form onSubmit={event => void submit(event)} noValidate>
            <CardStack.Body>
              <div className="grid gap-4">
                <TextField
                  id={`${mode}-username`}
                  label="管理员用户名"
                  value={values.username}
                  error={errors.username}
                  disabled={submitting}
                  onChange={value => setValues(previous => ({ ...previous, username: value }))}
                />
                <TextField
                  id={`${mode}-password`}
                  type="password"
                  label="管理员密码"
                  value={values.password}
                  error={errors.password}
                  disabled={submitting}
                  onChange={value => setValues(previous => ({ ...previous, password: value }))}
                />
                <TextField
                  id={`${mode}-confirm`}
                  type="password"
                  label="确认密码"
                  value={values.confirm}
                  error={errors.confirm}
                  disabled={submitting}
                  onChange={value => setValues(previous => ({ ...previous, confirm: value }))}
                />
              </div>
            </CardStack.Body>
            <CardStack.Footer>
              <p className="text-ui-xs text-muted-foreground">初始管理员创建后即可登录。</p>
              <Button type="submit" disabled={submitting}>
                {submitting ? '初始化中…' : '完成初始化'}
              </Button>
            </CardStack.Footer>
          </form>
        </CardStack.Current>
      </CardStack>
    </PageShell>
  )
}

function CustomPreview({ onStatus, mode }: PreviewProps) {
  const [step, setStep] = useState(0)
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward')
  const [values, setValues] = useState({
    accountServiceUrl: '',
    accountSecretKey: '',
    serverUrl: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  const go = (next: number): void => {
    setDirection(next > step ? 'forward' : 'backward')
    setStep(next)
  }

  const submit = async (): Promise<void> => {
    const nextErrors: Record<string, string> = {}
    if (values.accountServiceUrl.trim() === '') nextErrors.accountServiceUrl = '账号服务地址不能为空'
    if (values.accountSecretKey.trim() === '') nextErrors.accountSecretKey = '服务间鉴权 Key 不能为空'
    if (values.serverUrl.trim() === '') nextErrors.serverUrl = '服务地址不能为空'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.accountServiceUrl !== undefined || nextErrors.accountSecretKey !== undefined) go(0)
      onStatus('error')
      return
    }

    setSubmitting(true)
    onStatus('idle')
    await new Promise(resolve => window.setTimeout(resolve, 600))
    setSubmitting(false)
    onStatus('success')
  }

  const isAccountStep = step === 0

  return (
    <PageShell title="初始化 Notice" description="首次运行，请填写服务基础配置。">
      <CardStack data-direction={direction}>
        {step > 0 ? (
          <CardStack.Previous key={`previous-${step}`} asChild>
            <button type="button" onClick={() => go(step - 1)}>
              <span>已完成 {step} 步</span>
              <span>返回上一步</span>
            </button>
          </CardStack.Previous>
        ) : null}
        <CardStack.Current key={`current-${step}`} data-direction={direction}>
          <CardStack.Body>
            <div className="mb-5">
              <p className="text-ui-xs font-medium text-muted-foreground">
                {`第 ${step + 1} 步，共 2 步`}
              </p>
              <h2 className="mt-1 text-ui-lg font-semibold text-foreground">
                {isAccountStep ? '连接账号服务' : '设置服务地址'}
              </h2>
              <p className="mt-1 text-ui-sm text-muted-foreground">
                {isAccountStep
                  ? 'Notice 通过服务间凭据访问账号服务。'
                  : '用于生成登录回调、跨域白名单与对外链接。'}
              </p>
            </div>
            {isAccountStep ? (
              <div className="grid gap-4">
                <TextField
                  id={`${mode}-account-url`}
                  type="url"
                  label="账号服务地址"
                  placeholder="https://account.example.com"
                  value={values.accountServiceUrl}
                  error={errors.accountServiceUrl}
                  disabled={submitting}
                  onChange={value => setValues(previous => ({ ...previous, accountServiceUrl: value }))}
                />
                <TextField
                  id={`${mode}-secret-key`}
                  type="password"
                  label="服务间鉴权 Key"
                  value={values.accountSecretKey}
                  error={errors.accountSecretKey}
                  disabled={submitting}
                  onChange={value => setValues(previous => ({ ...previous, accountSecretKey: value }))}
                />
              </div>
            ) : (
              <TextField
                id={`${mode}-server-url`}
                type="url"
                label="Notice 服务地址"
                placeholder="https://notice.example.com"
                value={values.serverUrl}
                error={errors.serverUrl}
                disabled={submitting}
                onChange={value => setValues(previous => ({ ...previous, serverUrl: value }))}
              />
            )}
          </CardStack.Body>
          <CardStack.Footer>
            {isAccountStep ? (
              <>
                <p className="text-ui-xs text-muted-foreground">还可以在下一步设置服务地址。</p>
                <Button type="button" onClick={() => go(1)}>下一步</Button>
              </>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={() => go(0)}>上一步</Button>
                <Button type="button" disabled={submitting} onClick={() => void submit()}>
                  {submitting ? '初始化中…' : '完成初始化'}
                </Button>
              </>
            )}
          </CardStack.Footer>
        </CardStack.Current>
        {step < 1 ? (
          <CardStack.Next key={`next-${step}`}>
            <span>后面还有 1 个步骤：设置服务地址</span>
          </CardStack.Next>
        ) : null}
      </CardStack>
    </PageShell>
  )
}

function Preview() {
  const [status, setStatus] = useState<Status>('idle')
  const [mode, setMode] = useState<Mode>(() => (
    new URLSearchParams(window.location.search).get('mode') === 'custom' ? 'custom' : 'admin'
  ))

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
            {item === 'admin' ? '标准管理员' : '分步初始化'}
          </button>
        ))}
      </div>

      {mode === 'admin'
        ? <AdminPreview mode={mode} onStatus={setStatus} />
        : <CustomPreview mode={mode} onStatus={setStatus} />}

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
          {status === 'success' ? '模拟提交成功' : '请补全基础配置'}
        </div>
      )}
    </>
  )
}

const container = document.getElementById('root')
if (container === null) throw new Error('missing #root')
createRoot(container).render(<Preview />)
