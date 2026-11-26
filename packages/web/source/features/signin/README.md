# Signin Dialog Provider

登录弹窗组件，提供统一的登录状态管理和用户交互界面。

## 功能特性

- 🔌 **插件化设计**：通过 API 配置适配不同的认证系统
- 🌍 **i18n 支持**：支持自定义文案，方便国际化
- 🎨 **完整状态管理**：支持 6 种状态：打开中、等待登录、登录成功、登录失败、用户取消、票据过期
- 🔄 **自动轮询**：自动管理登录窗口和状态同步
- ⏱️ **智能超时**：票据过期自动提示
- 📦 **Context API**：基于 React Context 提供登录方法
- 💾 **状态持久化**：自动保存登录状态，页面刷新或跳转后自动恢复
- 🔁 **自动状态同步**：service 每次提交状态后自动判断是否需要持久化
- ✨ **优雅反馈**：每个状态都有对应的视觉反馈和用户交互

## 移动端支持与状态持久化

组件内置了先进的状态持久化机制，特别适用于移动端场景：

### 自动保存机制

- **提交即持久化**：service 在 `commit()` 后判断当前状态是否需要保存，不依赖状态库
- **自动保存**：状态变更后同步写入 localStorage
- **智能触发**：只在有活跃票据或非空闲状态时保存，避免不必要的存储

### 自动恢复流程

1. **初始化检查**：服务启动时自动从 localStorage 读取状态
2. **票据验证**：检查票据是否过期（基于票据本身的 `expiredTime`）
3. **恢复状态**：恢复弹窗显示和登录状态
4. **继续轮询**：如果是等待中状态，自动继续轮询检查

### 自动清理

在以下情况下自动清理持久化数据：

- ✅ 登录成功完成
- ✅ 用户主动取消登录
- ✅ 票据已过期
- ✅ 登录出现错误
- ✅ 用户主动关闭弹窗

### 实际场景示例

#### 场景 1: 页面刷新

```text
用户操作流程：
1. 用户点击"登录"按钮
2. 弹窗显示"等待登录"
3. 用户刷新页面 (F5 或下拉刷新)
4. ✨ 页面重新加载后，弹窗自动显示"等待登录"
5. 继续轮询检查登录状态
6. 用户在新窗口完成登录
7. 原页面自动检测到并执行 onSuccess 回调
```

#### 场景 2: 移动端后台切换

```text
用户操作流程：
1. 移动端用户点击"登录"
2. 打开新标签页进入登录页
3. 用户切换回原应用继续浏览
4. ✨ 状态自动保存，弹窗保持显示
5. 用户切换到登录页完成登录
6. 切换回原应用
7. ✨ 自动检测到登录成功并跳转
```

#### 场景 3: 意外关闭恢复

```text
用户操作流程：
1. 用户开始登录流程
2. 浏览器意外崩溃或被关闭
3. 用户重新打开浏览器
4. ✨ 如果票据未过期，自动恢复登录状态
5. 继续之前的登录流程
```

这意味着即使用户在登录页面停留很久，或者中途切换到其他应用，返回后登录流程仍会继续，无需重新开始。

## 样式配置

组件使用 shadcn 标准的 CSS 变量系统,确保与 shadcn/ui 组件库风格一致。在使用前,需要在项目中配置这些变量。

### CSS 变量定义

在您的全局 CSS 文件中添加以下变量定义:

```css
@layer base {
  :root {
    --radius: 0.625rem;
    --background: oklch(1 0 0);
    --foreground: oklch(0.145 0 0);
    --card: oklch(1 0 0);
    --card-foreground: oklch(0.145 0 0);
    --popover: oklch(1 0 0);
    --popover-foreground: oklch(0.145 0 0);
    --primary: oklch(0.205 0 0);
    --primary-foreground: oklch(0.985 0 0);
    --secondary: oklch(0.97 0 0);
    --secondary-foreground: oklch(0.205 0 0);
    --muted: oklch(0.97 0 0);
    --muted-foreground: oklch(0.556 0 0);
    --accent: oklch(0.97 0 0);
    --accent-foreground: oklch(0.205 0 0);
    --destructive: oklch(0.577 0.245 27.325);
    --destructive-foreground: oklch(0.985 0 0);
    --border: oklch(0.922 0 0);
    --input: oklch(0.922 0 0);
    --ring: oklch(0.708 0 0);
  }
  
  .dark {
    --background: oklch(0.145 0 0);
    --foreground: oklch(0.985 0 0);
    --card: oklch(0.205 0 0);
    --card-foreground: oklch(0.985 0 0);
    --popover: oklch(0.269 0 0);
    --popover-foreground: oklch(0.985 0 0);
    --primary: oklch(0.922 0 0);
    --primary-foreground: oklch(0.205 0 0);
    --secondary: oklch(0.269 0 0);
    --secondary-foreground: oklch(0.985 0 0);
    --muted: oklch(0.269 0 0);
    --muted-foreground: oklch(0.708 0 0);
    --accent: oklch(0.371 0 0);
    --accent-foreground: oklch(0.985 0 0);
    --destructive: oklch(0.704 0.191 22.216);
    --destructive-foreground: oklch(0.985 0 0);
    --border: oklch(1 0 0 / 10%);
    --input: oklch(1 0 0 / 15%);
    --ring: oklch(0.556 0 0);
  }
}
```

### 自定义主题

您可以根据品牌设计修改这些变量:

#### 修改主题色

```css
:root {
  /* 改为蓝色主题 */
  --primary: oklch(0.5 0.2 250); /* 蓝色 */
  --primary-foreground: oklch(0.985 0 0);
}
```

#### 修改圆角

```css
:root {
  --radius: 0.75rem; /* 更圆润的圆角 */
}
```

#### 修改边框颜色

```css
:root {
  --border: oklch(0.91 0 0); /* 更淡的边框 */
  --input: oklch(0.91 0 0);
}
```

### 颜色应用

组件中各颜色变量的使用场景:

- **primary**: 登录按钮背景色
- **primary-foreground**: 登录按钮文字颜色
- **foreground**: 标题文字颜色
- **muted-foreground**: 描述文字颜色
- **destructive**: 错误状态图标和文字颜色
- **border**: 对话框边框颜色
- **background**: 对话框背景色
- **accent**: 次要按钮背景色
- **accent-foreground**: 次要按钮文字颜色

## 快速开始

### 1. 实现 API 配置

首先需要实现 `SigninApi` 接口,适配您的认证系统。接口使用 `CatchResult` 类型提供更好的错误处理：

```tsx
import type { SigninApi, ApplySigninResult, CheckStatusResult } from '@taicode/web'
import { catchIt } from '@taicode/common-base'

const signinApi: SigninApi = {
  // 申请认证票据
  applySignin: async () => {
    return catchIt(async () => {
      const response = await fetch('/api/auth/ticket', { method: 'POST' })
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }
      
      const data = await response.json()
      
      return {
        ticket: data.ticketId,
        signinUrl: data.signinUrl, // 登录页 URL
        expiredTime: data.expiredAt
      }
    })
  },

  // 检查票据状态
  checkStatus: async (ticketId) => {
    return catchIt(async () => {
      const response = await fetch(`/api/auth/ticket/${ticketId}`)
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }
      
      const data = await response.json()
      
      return {
        status: data.status, // 'Pending' | 'Finished' | 'Expired' | 'Cancelled'
        token: data.token
      }
    })
  },

  // 认证成功后的回调（可选）
  onSuccess: async (token) => {
    // 保存 token 到 cookie/localStorage
    localStorage.setItem('auth_token', token)
    
    // 可以在这里重新获取用户信息等
    await fetchUserInfo()
  },

  // 用户取消登录时的回调（可选）
  onCancel: async () => {
    // 清理可能存在的临时数据
    console.log('User cancelled login')
    
    // 可以在这里记录分析数据
    await analytics.track('login_cancelled')
  }
}
```

### 2. 使用 Provider

```tsx
import { SigninDialogProvider } from '@taicode/web'

function App() {
  return (
    <SigninDialogProvider apis={signinApi}>
      <YourApp />
    </SigninDialogProvider>
  )
}
```

### 3. 调用登录

在任何子组件中调用登录：

```tsx
import { useSignin } from '@taicode/web'

function LoginButton() {
  const { signin } = useSignin()
  
  return (
    <button onClick={signin}>
      登录
    </button>
  )
}
```

## 自定义文案（i18n）

通过 `texts` 属性传入自定义文案：

```tsx
import { SigninDialogProvider, SigninDialogTexts } from '@taicode/web'
import { useTranslation } from 'react-i18next'

function App() {
  const { t } = useTranslation()
  
  const signinTexts: SigninDialogTexts = {
    // 标题文案
    openingTitle: t('signin.opening_title'),
    waitingTitle: t('signin.waiting_title'),
    successTitle: t('signin.success_title'),
    errorTitle: t('signin.error_title'),
    cancelledTitle: t('signin.cancelled_title'),
    expiredTitle: t('signin.expired_title'),
    
    // 描述文案
    openingDescription: t('signin.opening_desc'),
    waitingDescription: t('signin.waiting_desc'),
    successDescription: t('signin.success_desc'),
    waitingHint: t('signin.waiting_hint'),
    errorDescription: t('signin.error_desc'),
    cancelledDescription: t('signin.cancelled_desc'),
    expiredDescription: t('signin.expired_desc'),
    
    // 按钮文案
    reopenButton: t('signin.reopen_btn'),
    retryButton: t('signin.retry_btn'),
    cancelButton: t('signin.cancel_btn'),
    closeButton: t('signin.close_btn')
  }
  
  return (
    <SigninDialogProvider 
      apis={signinApi}
      texts={signinTexts}
    >
      <YourApp />
    </SigninDialogProvider>
  )
}
```

## API 参考

### SigninDialogProvider Props

| 属性 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| children | ReactNode | 是 | - | 子组件 |
| apis | SigninApi | 是 | - | API 配置，用于适配认证系统 |
| texts | SigninDialogTexts | 否 | 默认中文文案 | 自定义文案配置 |

### SigninApi

```typescript
interface SigninApi {
  // 申请跨域认证票据
  applySignin: () => Promise<CatchResult<ApplySigninResult, SigninApiError>>
  
  // 检查票据状态
  checkStatus: (ticket: string) => Promise<CatchResult<CheckStatusResult, SigninApiError>>
  
  // 认证成功后的回调（可选）
  onSuccess?: (token: string) => Promise<void> | void
  
  // 用户取消登录时的回调（可选）
  onCancel?: () => Promise<void> | void
}
```

### ApplySigninResult

```typescript
interface ApplySigninResult {
  ticket: string           // 票据 ID
  signinUrl: string        // 登录页 URL
  expiredTime: string | Date  // 过期时间
}
```

### CheckStatusResult

```typescript
interface CheckStatusResult {
  status: SigninStatus  // 当前状态
  token?: string        // 认证成功后的令牌（仅在 status 为 Finished 时存在）
}

type SigninStatus = 'Pending' | 'Finished' | 'Expired' | 'Cancelled'
```

### SigninDialogTexts

```typescript
interface SigninDialogTexts {
  // 标题文案
  openingTitle?: string         // 打开登录页标题，默认：'正在打开登录页'
  waitingTitle?: string         // 等待登录标题，默认：'等待登录'
  successTitle?: string         // 登录成功标题，默认：'登录成功'
  errorTitle?: string           // 登录失败标题，默认：'登录失败'
  cancelledTitle?: string       // 登录已取消标题，默认：'登录已取消'
  expiredTitle?: string         // 票据已过期标题，默认：'登录已过期'
  
  // 描述文案
  openingDescription?: string   // 正在打开登录窗口描述，默认：'正在为您打开登录窗口...'
  waitingDescription?: string   // 请在新窗口中完成登录描述，默认：'请在新窗口中完成登录'
  successDescription?: string   // 登录成功描述，默认：'登录成功！正在跳转...'
  waitingHint?: string          // 登录成功后提示，默认：'登录成功后此窗口将自动关闭'
  errorDescription?: string     // 登录错误描述，默认：'登录过程中出现错误'
  cancelledDescription?: string // 登录已被取消描述，默认：'您已取消本次登录'
  expiredDescription?: string   // 票据已过期描述，默认：'登录票据已过期，请重新登录'
  
  // 按钮文案
  reopenButton?: string         // 重新打开登录窗口按钮，默认：'重新打开登录窗口'
  retryButton?: string          // 重新登录按钮，默认：'重新登录'
  cancelButton?: string         // 取消按钮，默认：'取消'
  closeButton?: string          // 关闭按钮，默认：'关闭'
}
```

## 状态流转

组件支持以下 6 种状态，每种状态都有对应的视觉反馈：

1. **idle**（空闲）：初始状态，弹窗关闭
2. **opening**（打开中）：正在申请登录票据，显示加载动画
3. **waiting**（等待中）：票据申请成功，等待用户在新窗口完成登录
4. **success**（成功）：登录成功，显示成功图标（1.5秒后自动关闭）
5. **error**（失败）：登录过程出错，显示错误信息和重试按钮
6. **cancelled**（已取消）：用户取消登录，显示取消提示（3秒后自动关闭）
7. **expired**（已过期）：票据过期，显示过期提示和重试按钮（3秒后自动关闭）

状态流转图：

```plaintext
idle → opening → waiting → success → idle
         ↓          ↓         
       error    cancelled
         ↓          ↓
       idle       idle
                    
      waiting → expired → idle
```

## 完整示例

以下是一个使用 fetch API 的完整示例：

```tsx
import React from 'react'
import { SigninDialogProvider, SigninApiConfig, useSignin } from '@taicode/web'

// 1. 实现 API 配置
const signinApi: SigninApi = {
  applySignin: async () => {
    return catchIt(async () => {
      const response = await fetch('https://api.example.com/auth/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      })
      const data = await response.json()
      
      return {
        ticket: data.ticketId,
        signinUrl: data.signinUrl,
        expiredTime: data.expiredAt
      }
    })
  },

  checkStatus: async (ticketId) => {
    return catchIt(async () => {
      const response = await fetch(`https://api.example.com/auth/ticket/${ticketId}`)
      const data = await response.json()
      
      return {
        status: data.status,
        token: data.token
      }
    })
  },

  onSuccess: async (token) => {
    // 保存 token
    document.cookie = `auth_token=${token}; path=/; max-age=2592000`
    
    // 重新加载用户信息
    window.location.reload()
  }
}

// 2. 登录按钮组件
function LoginButton() {
  const { signin } = useSignin()
  
  return (
    <button
      onClick={signin}
      className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
    >
      登录
    </button>
  )
}

// 3. 应用根组件
function App() {
  return (
    <SigninDialogProvider apis={signinApi}>
      <div className="p-8">
        <h1>My Application</h1>
        <LoginButton />
      </div>
    </SigninDialogProvider>
  )
}

export default App
```

## 使用场景

1. **跨域单点登录（SSO）**：适配各种 SSO 系统
2. **第三方认证**：OAuth、SAML 等认证方式
3. **多租户系统**：不同租户使用不同的认证服务
4. **微前端架构**：统一的登录体验

## 注意事项

- `apiConfig` 是必需的，需要实现所有必需方法
- 票据状态会每 2 秒自动检查一次，直到完成或过期
- 所有文案都是可选的，未提供的文案会使用默认中文
- 建议在应用的根组件处使用 Provider
- 登录窗口会自动管理，无需手动处理窗口状态
- `onAuthSuccess` 回调在认证成功后执行，可用于保存 token、刷新用户信息等操作
