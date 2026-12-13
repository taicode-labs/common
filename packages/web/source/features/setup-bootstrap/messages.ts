export type BootstrapSetupTexts = {
  readonly brandName: string
  readonly title: string
  readonly subtitle: string
  readonly usernameLabel: string
  readonly passwordLabel: string
  readonly confirmPasswordLabel: string
  readonly showPassword: string
  readonly hidePassword: string
  readonly submit: string
  readonly submitting: string
  readonly submitError: string
  readonly usernameRequired: string
  readonly passwordMin: string
  readonly confirmPasswordRequired: string
  readonly passwordMismatch: string
  readonly taglinePrimary: string
  readonly taglineSecondary: string
  readonly asideDescription: string
  readonly footer: string
}

export const bootstrapSetupMessages: Readonly<Record<string, BootstrapSetupTexts>> = {
  'zh-CN': {
    brandName: 'Taicode Labs',
    title: '系统初始化',
    subtitle: '首次运行，请创建初始管理员账号。',
    usernameLabel: '管理员用户名',
    passwordLabel: '管理员密码',
    confirmPasswordLabel: '确认密码',
    showPassword: '显示密码',
    hidePassword: '隐藏密码',
    submit: '完成初始化',
    submitting: '初始化中…',
    submitError: '初始化失败，请重试',
    usernameRequired: '管理员用户名不能为空',
    passwordMin: '密码至少 {count} 位',
    confirmPasswordRequired: '请确认密码',
    passwordMismatch: '两次输入的密码不一致',
    taglinePrimary: '初始化你的工作空间',
    taglineSecondary: '从第一个管理员开始',
    asideDescription: '创建初始管理员后即可登录，并继续完成系统配置。',
    footer: 'Taicode Labs',
  },
  'en-US': {
    brandName: 'Taicode Labs',
    title: 'System setup',
    subtitle: 'First run. Create the initial administrator account.',
    usernameLabel: 'Admin username',
    passwordLabel: 'Admin password',
    confirmPasswordLabel: 'Confirm password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    submit: 'Complete setup',
    submitting: 'Setting up…',
    submitError: 'Setup failed. Please try again.',
    usernameRequired: 'Admin username is required',
    passwordMin: 'Password must be at least {count} characters',
    confirmPasswordRequired: 'Please confirm the password',
    passwordMismatch: 'Passwords do not match',
    taglinePrimary: 'Initialize your workspace',
    taglineSecondary: 'Starting with the first administrator',
    asideDescription: 'After the initial administrator is created, sign in and continue configuring the system.',
    footer: 'Taicode Labs',
  },
}
