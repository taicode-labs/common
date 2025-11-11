import React from 'react'
import { SigninDialogProvider, useSignin } from '@taicode/common-web/signin'
import type { SigninApi, ApplySigninResult, CheckStatusResult, SigninStatus } from '@taicode/common-web/signin'
import { catchIt } from '@taicode/common-base'

// 模拟的票据存储
let mockTicket: ApplySigninResult | null = null
let mockStatus: SigninStatus = 'Pending'
let mockToken: string | null = null

// 模拟配置状态
interface MockConfig {
  applyDelay: number // 申请票据延迟（ms）
  checkDelay: number // 检查状态延迟（ms）
  autoSuccessDelay: number // 自动成功延迟（ms），0 表示不自动成功
  shouldFail: boolean // 是否模拟失败
  shouldCancel: boolean // 是否模拟取消
}

const defaultConfig: MockConfig = {
  applyDelay: 500,
  checkDelay: 300,
  autoSuccessDelay: 5000, // 5秒后自动成功
  shouldFail: false,
  shouldCancel: false
}

/**
 * 创建模拟的 Signin API
 */
function createMockSigninApi(config: MockConfig): SigninApi {
  // 自动成功计时器
  let autoSuccessTimer: ReturnType<typeof setTimeout> | null = null

  return {
    applySignin: async () => {
      return catchIt(async () => {
        // 模拟延迟
        await new Promise(resolve => setTimeout(resolve, config.applyDelay))

        if (config.shouldFail) {
          throw new Error('模拟申请票据失败')
        }

        // 创建模拟票据
        const ticketId = `ticket_${Date.now()}`
        mockTicket = {
          ticket: ticketId,
          signinUrl: `https://mock-auth.example.com/signin/${ticketId}`,
          expiredTime: new Date(Date.now() + 60000) // 1分钟后过期
        }
        mockStatus = 'Pending'
        mockToken = null

        // 如果配置了自动成功，启动计时器
        if (config.autoSuccessDelay > 0 && !config.shouldCancel) {
          autoSuccessTimer = setTimeout(() => {
            mockStatus = 'Finished'
            mockToken = `mock_token_${Date.now()}`
          }, config.autoSuccessDelay)
        } else if (config.shouldCancel) {
          // 如果配置了取消，2秒后自动取消
          setTimeout(() => {
            mockStatus = 'Cancelled'
          }, 2000)
        }

        return mockTicket
      })
    },

    checkStatus: async (ticket) => {
      return catchIt(async () => {
        // 模拟延迟
        await new Promise(resolve => setTimeout(resolve, config.checkDelay))

        if (!mockTicket || mockTicket.ticket !== ticket) {
          throw new Error('票据不存在')
        }

        // 检查是否过期
        const now = new Date()
        const expiredTime = new Date(mockTicket.expiredTime)
        if (now > expiredTime) {
          mockStatus = 'Expired'
        }

        const result: CheckStatusResult = {
          status: mockStatus,
          token: mockStatus === 'Finished' ? mockToken ?? undefined : undefined
        }

        return result
      })
    },

    onSuccess: async (token) => {
      console.log('✅ 登录成功！Token:', token)
      // 清理计时器
      if (autoSuccessTimer) {
        clearTimeout(autoSuccessTimer)
        autoSuccessTimer = null
      }
    },

    onCancel: async () => {
      console.log('❌ 用户取消登录')
      // 清理计时器
      if (autoSuccessTimer) {
        clearTimeout(autoSuccessTimer)
        autoSuccessTimer = null
      }
    }
  }
}

/**
 * 设置面板组件
 */
function SettingsPanel({ config, onChange }: { 
  config: MockConfig
  onChange: (config: MockConfig) => void 
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="mb-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
        模拟设置
      </h3>

      <div className="space-y-4">
        {/* 申请票据延迟 */}
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            申请票据延迟: {config.applyDelay}ms
          </label>
          <input
            type="range"
            min="0"
            max="3000"
            step="100"
            value={config.applyDelay}
            onChange={(e) => onChange({ ...config, applyDelay: Number(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* 检查状态延迟 */}
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            检查状态延迟: {config.checkDelay}ms
          </label>
          <input
            type="range"
            min="0"
            max="2000"
            step="100"
            value={config.checkDelay}
            onChange={(e) => onChange({ ...config, checkDelay: Number(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* 自动成功延迟 */}
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            自动成功延迟: {config.autoSuccessDelay > 0 ? `${config.autoSuccessDelay}ms` : '禁用'}
          </label>
          <input
            type="range"
            min="0"
            max="10000"
            step="500"
            value={config.autoSuccessDelay}
            onChange={(e) => onChange({ ...config, autoSuccessDelay: Number(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* 模拟失败 */}
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="shouldFail"
            checked={config.shouldFail}
            onChange={(e) => onChange({ ...config, shouldFail: e.target.checked })}
            className="size-4"
          />
          <label htmlFor="shouldFail" className="text-sm font-medium text-slate-700 dark:text-slate-300">
            模拟申请票据失败
          </label>
        </div>

        {/* 模拟取消 */}
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="shouldCancel"
            checked={config.shouldCancel}
            onChange={(e) => onChange({ ...config, shouldCancel: e.target.checked })}
            className="size-4"
          />
          <label htmlFor="shouldCancel" className="text-sm font-medium text-slate-700 dark:text-slate-300">
            模拟用户取消登录 (2秒后)
          </label>
        </div>

        {/* 重置按钮 */}
        <button
          onClick={() => onChange(defaultConfig)}
          className="w-full rounded-lg bg-slate-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
        >
          重置为默认值
        </button>
      </div>
    </div>
  )
}

/**
 * 登录按钮组件
 */
function LoginButton() {
  const { signin } = useSignin()

  return (
    <button
      onClick={signin}
      className="rounded-lg bg-emerald-600 px-6 py-3 text-base font-medium text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
    >
      点击登录
    </button>
  )
}

/**
 * Signin 演示页面
 */
export function SigninDemo() {
  const [config, setConfig] = React.useState<MockConfig>(defaultConfig)
  const [showSettings, setShowSettings] = React.useState(true)

  // 创建 API 实例（当配置变化时重新创建）
  const signinApi = React.useMemo(() => createMockSigninApi(config), [config])

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-8 dark:from-slate-900 dark:to-slate-800">
      <div className="mx-auto max-w-4xl">
        {/* 标题 */}
        <div className="mb-8 text-center">
          <h1 className="mb-2 text-4xl font-bold text-slate-900 dark:text-slate-100">
            Signin Dialog 演示
          </h1>
          <p className="text-slate-600 dark:text-slate-400">
            点击下方按钮触发登录流程，所有 API 调用都是模拟的
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* 左侧：演示区域 */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white p-8 dark:border-slate-700 dark:bg-slate-900">
            <SigninDialogProvider apis={signinApi}>
              <div className="flex flex-col items-center gap-6">
                <div className="rounded-full bg-emerald-100 p-6 dark:bg-emerald-900/30">
                  <svg 
                    className="size-16 text-emerald-600 dark:text-emerald-400" 
                    fill="none" 
                    viewBox="0 0 24 24" 
                    stroke="currentColor"
                  >
                    <path 
                      strokeLinecap="round" 
                      strokeLinejoin="round" 
                      strokeWidth={2} 
                      d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" 
                    />
                  </svg>
                </div>

                <LoginButton />

                <div className="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
                  <p>提示：</p>
                  <p>• 登录窗口会在新标签页打开（模拟）</p>
                  <p>• 根据右侧设置自动完成或取消</p>
                  <p>• 查看浏览器控制台了解回调信息</p>
                </div>
              </div>
            </SigninDialogProvider>
          </div>

          {/* 右侧：设置面板 */}
          <div>
            <div className="mb-4 flex items-center justify-between">
              <button
                onClick={() => setShowSettings(!showSettings)}
                className="flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
              >
                <svg 
                  className={`size-5 transition-transform ${showSettings ? 'rotate-90' : ''}`}
                  fill="none" 
                  viewBox="0 0 24 24" 
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
                {showSettings ? '隐藏设置' : '显示设置'}
              </button>
            </div>

            {showSettings && <SettingsPanel config={config} onChange={setConfig} />}

            {/* 当前状态显示 */}
            <div className="mt-6 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/30">
              <h4 className="mb-2 font-medium text-blue-900 dark:text-blue-100">当前模拟状态</h4>
              <div className="space-y-1 text-sm text-blue-700 dark:text-blue-300">
                <p>• 票据ID: {mockTicket?.ticket || '未创建'}</p>
                <p>• 登录状态: {mockStatus}</p>
                <p>• Token: {mockToken || '未生成'}</p>
              </div>
            </div>
          </div>
        </div>

        {/* 代码示例 */}
        <div className="mt-8 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
          <h3 className="mb-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            使用示例
          </h3>
          <pre className="overflow-x-auto rounded bg-slate-100 p-4 text-sm dark:bg-slate-800">
            <code className="text-slate-800 dark:text-slate-200">{`import { SigninDialogProvider, useSignin } from '@taicode/common-web/signin'

// 1. 实现 API 配置
const signinApi: SigninApi = {
  applySignin: async () => {
    const res = await fetch('/api/auth/apply')
    const data = await res.json()
    return { 
      ticket: data.ticketId, 
      signinUrl: data.url,
      expiredTime: data.expiredAt 
    }
  },
  checkStatus: async (ticket) => {
    const res = await fetch(\`/api/auth/check/\${ticket}\`)
    const data = await res.json()
    return { status: data.status, token: data.token }
  },
  onSuccess: async (token) => {
    localStorage.setItem('token', token)
    window.location.reload()
  }
}

// 2. 使用 Provider
<SigninDialogProvider apis={signinApi}>
  <YourApp />
</SigninDialogProvider>

// 3. 调用登录
function LoginButton() {
  const { signin } = useSignin()
  return <button onClick={signin}>登录</button>
}`}</code>
          </pre>
        </div>
      </div>
    </div>
  )
}
