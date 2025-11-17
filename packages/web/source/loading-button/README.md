# LoadingButton 组件

自动处理异步操作加载状态的按钮组件，基于 Catalyst Button 构建。

## 功能特性

- 🔄 **自动加载状态**: 自动检测并处理 onClick 中的异步操作
- 🎨 **完全兼容**: 继承 Button 的所有样式和属性
- 🚫 **自动禁用**: 加载中自动禁用按钮，防止重复提交
- ✨ **自定义文案**: 支持自定义加载中的显示文本
- 🎯 **类型安全**: 完整的 TypeScript 类型支持

## 快速开始

### 基础用法

```tsx
import { LoadingButton } from '@taicode/common-web/loading-button'

function MyComponent() {
  const handleSave = async () => {
    await fetch('/api/save', { method: 'POST' })
  }

  return (
    <LoadingButton onClick={handleSave}>
      保存
    </LoadingButton>
  )
}
```

### 自定义加载文本

```tsx
<LoadingButton 
  onClick={handleSave}
  loadingText="正在保存..."
>
  保存
</LoadingButton>
```

### 自定义加载内容（支持图标）

```tsx
import { ArrowPathIcon } from '@heroicons/react/24/outline'

<LoadingButton 
  onClick={handleSave}
  loadingText={
    <>
      <ArrowPathIcon className="size-4 animate-spin" />
      保存中...
    </>
  }
>
  保存
</LoadingButton>
```

### 加载时不禁用按钮

某些场景下，你可能希望在加载时仍然允许用户交互：

```tsx
<LoadingButton 
  onClick={handleSave}
  disableOnLoading={false}
>
  保存
</LoadingButton>
```

### 使用不同的颜色

完全支持 Button 组件的所有颜色选项：

```tsx
<LoadingButton color="blue" onClick={handleSubmit}>
  提交
</LoadingButton>

<LoadingButton color="red" onClick={handleDelete}>
  删除
</LoadingButton>

<LoadingButton color="green" onClick={handleConfirm}>
  确认
</LoadingButton>
```

### 使用不同的样式

```tsx
{/* 轮廓样式 */}
<LoadingButton outline onClick={handleSave}>
  保存
</LoadingButton>

{/* 简单样式 */}
<LoadingButton plain onClick={handleSave}>
  保存
</LoadingButton>
```

### 错误处理

异步操作抛出的错误会被重新抛出，你需要自己处理：

```tsx
const handleSave = async () => {
  try {
    await fetch('/api/save', { method: 'POST' })
    // 成功处理
  } catch (error) {
    // 错误处理
    console.error('保存失败', error)
  }
}

<LoadingButton onClick={handleSave}>
  保存
</LoadingButton>
```

### 配合表单使用

```tsx
function LoginForm() {
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // 提交表单数据
    await loginUser(formData)
  }

  return (
    <form onSubmit={handleSubmit}>
      <input type="email" />
      <input type="password" />
      <LoadingButton type="submit" color="blue">
        登录
      </LoadingButton>
    </form>
  )
}
```

## API 参考

### LoadingButton Props

继承所有 Button 组件的属性，额外提供以下属性：

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| loadingText | `React.ReactNode` | `'加载中...'` | 加载时显示的内容 |
| disableOnLoading | `boolean` | `true` | 加载时是否禁用按钮 |
| onClick | `(event) => void \| Promise<void>` | - | 点击事件处理函数，支持异步 |

### 继承的 Button 属性

| 属性 | 类型 | 说明 |
|------|------|------|
| color | `ButtonColor` | 按钮颜色主题 |
| outline | `boolean` | 是否使用轮廓样式 |
| plain | `boolean` | 是否使用简单样式 |
| disabled | `boolean` | 是否禁用按钮 |
| className | `string` | 自定义 CSS 类名 |
| children | `React.ReactNode` | 按钮内容 |

#### 可用颜色

`dark/zinc` | `light` | `dark/white` | `dark` | `white` | `zinc` | `indigo` | `cyan` | `red` | `orange` | `amber` | `yellow` | `lime` | `green` | `emerald` | `teal` | `sky` | `blue` | `violet` | `purple` | `fuchsia` | `pink` | `rose`

## 工作原理

1. **检测异步操作**: 组件会检查 `onClick` 返回值是否为 `Promise`
2. **设置加载状态**: 如果是异步操作，自动设置 `isLoading` 为 `true`
3. **显示加载内容**: 将按钮内容替换为 `loadingText`
4. **禁用按钮**: 如果 `disableOnLoading` 为 `true`（默认），禁用按钮
5. **恢复状态**: 异步操作完成后，恢复按钮原始状态

## 注意事项

- 同步的 `onClick` 不会触发加载状态
- 加载状态期间，即使 `disableOnLoading={false}`，重复点击也不会触发新的请求
- 异步操作中抛出的错误会被重新抛出，需要在 `onClick` 中自行处理
- 支持所有原生按钮属性和 Button 组件的自定义属性

## 使用场景

1. **表单提交**: 防止用户重复提交表单
2. **数据保存**: 保存数据时显示加载状态
3. **删除确认**: 删除操作时的加载反馈
4. **API 调用**: 任何需要等待的异步操作
5. **文件上传**: 上传文件时的状态展示

## 完整示例

```tsx
import { LoadingButton } from '@taicode/common-web/loading-button'
import { ArrowPathIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'

function UserProfile() {
  const [userData, setUserData] = useState({ name: '', email: '' })

  const handleSave = async () => {
    try {
      const response = await fetch('/api/user', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userData)
      })
      
      if (!response.ok) {
        throw new Error('保存失败')
      }
      
      alert('保存成功！')
    } catch (error) {
      alert('保存失败: ' + error.message)
    }
  }

  const handleDelete = async () => {
    if (!confirm('确定要删除账户吗？')) {
      return
    }
    
    await fetch('/api/user', { method: 'DELETE' })
    // 跳转到登出页面
  }

  return (
    <div className="space-y-4">
      <input
        type="text"
        value={userData.name}
        onChange={(e) => setUserData({ ...userData, name: e.target.value })}
      />
      <input
        type="email"
        value={userData.email}
        onChange={(e) => setUserData({ ...userData, email: e.target.value })}
      />
      
      <div className="flex gap-2">
        <LoadingButton 
          color="blue" 
          onClick={handleSave}
          loadingText={
            <>
              <ArrowPathIcon className="size-4 animate-spin" />
              保存中...
            </>
          }
        >
          保存更改
        </LoadingButton>
        
        <LoadingButton 
          color="red" 
          outline
          onClick={handleDelete}
          loadingText="删除中..."
        >
          删除账户
        </LoadingButton>
      </div>
    </div>
  )
}
```
