import { useMemo, type ReactNode } from 'react'
import { Lock, ShieldCheck, User } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'

import { SetupBootstrapPasswordField, SetupBootstrapTextField } from './fields.js'
import { SetupBootstrapForm, type SetupBootstrapFieldErrors } from './form.js'
import { SetupBootstrapLayout } from './layout.js'
import { bootstrapSetupMessages, type BootstrapSetupTexts } from './messages.js'

/**
 * 标准管理员账号初始化提交给业务的最小载荷。
 *
 * 确认密码只参与页面校验，不进入提交数据。
 */
export interface BootstrapSetupValues {
  readonly adminUsername: string
  readonly adminPassword: string
}

type FormValues = {
  readonly adminUsername: string
  readonly adminPassword: string
  readonly confirmPassword: string
}

const INITIAL_VALUES: FormValues = {
  adminUsername: '',
  adminPassword: '',
  confirmPassword: '',
}

export interface BootstrapSetupPageProps {
  /** 真正的创建管理员请求；失败时抛错，由表单展示错误并交给 `onError` */
  readonly submit: (values: BootstrapSetupValues) => Promise<void> | void
  /** 提交成功后的业务动作：刷新缓存、提示、跳转等 */
  readonly onSuccess?: (values: BootstrapSetupValues) => Promise<void> | void
  readonly onError?: (error: unknown) => void
  /** 密码最小长度；默认 6 */
  readonly minPasswordLength?: number
  readonly brand?: ReactNode
  readonly title?: string
  readonly description?: ReactNode
  readonly taglinePrimary?: string
  readonly taglineSecondary?: string
  readonly asideDescription?: ReactNode
  readonly aside?: ReactNode
  readonly footer?: ReactNode
  readonly headerActions?: ReactNode
  readonly texts?: Partial<BootstrapSetupTexts>
  readonly className?: string
}

/**
 * 标准管理员账号初始化页。
 *
 * 这是 `SetupBootstrapLayout` + `SetupBootstrapForm` + 标准字段的便捷组合，
 * 适合只需要创建初始管理员的业务。需要初始化其他配置项时，直接组合这些部件，
 * 不必被这个 preset 限制。
 */
export function BootstrapSetupPage(props: BootstrapSetupPageProps) {
  const {
    submit,
    onSuccess,
    onError,
    minPasswordLength = 6,
    brand,
    title,
    description,
    taglinePrimary,
    taglineSecondary,
    asideDescription,
    aside,
    footer,
    headerActions,
    className,
  } = props

  const t = useTranslate(bootstrapSetupMessages)
  const text = useMemo<BootstrapSetupTexts>(() => ({
    brandName: props.texts?.brandName ?? t('brandName'),
    title: props.texts?.title ?? t('title'),
    subtitle: props.texts?.subtitle ?? t('subtitle'),
    usernameLabel: props.texts?.usernameLabel ?? t('usernameLabel'),
    passwordLabel: props.texts?.passwordLabel ?? t('passwordLabel'),
    confirmPasswordLabel: props.texts?.confirmPasswordLabel ?? t('confirmPasswordLabel'),
    showPassword: props.texts?.showPassword ?? t('showPassword'),
    hidePassword: props.texts?.hidePassword ?? t('hidePassword'),
    submit: props.texts?.submit ?? t('submit'),
    submitting: props.texts?.submitting ?? t('submitting'),
    submitError: props.texts?.submitError ?? t('submitError'),
    usernameRequired: props.texts?.usernameRequired ?? t('usernameRequired'),
    passwordMin: props.texts?.passwordMin ?? t('passwordMin'),
    confirmPasswordRequired: props.texts?.confirmPasswordRequired ?? t('confirmPasswordRequired'),
    passwordMismatch: props.texts?.passwordMismatch ?? t('passwordMismatch'),
    taglinePrimary: props.texts?.taglinePrimary ?? t('taglinePrimary'),
    taglineSecondary: props.texts?.taglineSecondary ?? t('taglineSecondary'),
    asideDescription: props.texts?.asideDescription ?? t('asideDescription'),
    footer: props.texts?.footer ?? t('footer'),
  }), [props.texts, t])

  const validate = (values: FormValues): SetupBootstrapFieldErrors<FormValues> => {
    const errors: SetupBootstrapFieldErrors<FormValues> = {}
    if (values.adminUsername.trim() === '') errors.adminUsername = text.usernameRequired
    if (values.adminPassword.length < minPasswordLength) {
      errors.adminPassword = text.passwordMin.replace('{count}', String(minPasswordLength))
    }
    if (values.confirmPassword === '') {
      errors.confirmPassword = text.confirmPasswordRequired
    } else if (values.confirmPassword !== values.adminPassword) {
      errors.confirmPassword = text.passwordMismatch
    }
    return errors
  }

  const brandNode = brand ?? (
    <span className="text-sm font-medium text-foreground">{text.brandName}</span>
  )

  return (
    <SetupBootstrapLayout
      className={className}
      brand={brandNode}
      title={title ?? text.title}
      description={description === undefined ? text.subtitle : description}
      taglinePrimary={taglinePrimary ?? text.taglinePrimary}
      taglineSecondary={taglineSecondary ?? text.taglineSecondary}
      asideDescription={asideDescription ?? text.asideDescription}
      aside={aside}
      footer={footer === undefined ? text.footer : footer}
      headerActions={headerActions}
    >
      <SetupBootstrapForm
        initialValues={INITIAL_VALUES}
        validate={validate}
        submit={values => submit({
          adminUsername: values.adminUsername,
          adminPassword: values.adminPassword,
        })}
        onSuccess={values => onSuccess?.({
          adminUsername: values.adminUsername,
          adminPassword: values.adminPassword,
        })}
        onError={onError}
        submitLabel={text.submit}
        submittingLabel={text.submitting}
        submitErrorText={text.submitError}
      >
        {({ values, errors, setValue, disabled }) => (
          <>
            <SetupBootstrapTextField
              id="setup-admin-username"
              label={text.usernameLabel}
              icon={User}
              autoComplete="username"
              value={values.adminUsername}
              error={errors.adminUsername}
              disabled={disabled}
              onChange={value => setValue('adminUsername', value)}
            />
            <SetupBootstrapPasswordField
              id="setup-admin-password"
              label={text.passwordLabel}
              autoComplete="new-password"
              icon={Lock}
              value={values.adminPassword}
              error={errors.adminPassword}
              disabled={disabled}
              showPasswordLabel={text.showPassword}
              hidePasswordLabel={text.hidePassword}
              onChange={value => setValue('adminPassword', value)}
            />
            <SetupBootstrapPasswordField
              id="setup-admin-confirm-password"
              label={text.confirmPasswordLabel}
              autoComplete="new-password"
              icon={ShieldCheck}
              value={values.confirmPassword}
              error={errors.confirmPassword}
              disabled={disabled}
              showPasswordLabel={text.showPassword}
              hidePasswordLabel={text.hidePassword}
              onChange={value => setValue('confirmPassword', value)}
            />
          </>
        )}
      </SetupBootstrapForm>
    </SetupBootstrapLayout>
  )
}
